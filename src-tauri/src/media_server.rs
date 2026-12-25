use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::thread;
use std::time::Duration;

use rand::RngCore;
use url::Url;

const CHUNK_SIZE: usize = 64 * 1024;

#[derive(Clone)]
pub struct MediaServerInfo {
    pub base_url: String,
    #[cfg_attr(not(test), allow(dead_code))]
    pub token: String,
}

pub fn mime_type_for_path(file_path: &Path) -> &'static str {
    let ext = file_path
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "ogg" => "audio/ogg",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => "application/octet-stream",
    }
}

/// Parses an HTTP `Range: bytes=...` header against `total_size`.
/// Returns `Ok(Some((start, end)))` (inclusive), `Ok(None)` when absent, or `Err(())` when invalid/unsatisfiable.
pub fn parse_byte_range(header: &str, total_size: u64) -> Result<Option<(u64, u64)>, ()> {
    let trimmed = header.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let spec = trimmed
        .strip_prefix("bytes=")
        .or_else(|| trimmed.strip_prefix("BYTES="))
        .ok_or(())?;
    // Only handle single byte range
    let first = spec.split(',').next().unwrap_or("").trim();
    let (start_s, end_s) = first.split_once('-').ok_or(())?;
    let start_s = start_s.trim();
    let end_s = end_s.trim();

    if total_size == 0 {
        return Err(());
    }

    if start_s.is_empty() {
        // Suffix range: bytes=-N
        let suffix: u64 = end_s.parse().map_err(|_| ())?;
        if suffix == 0 {
            return Err(());
        }
        let start = total_size.saturating_sub(suffix);
        return Ok(Some((start, total_size - 1)));
    }

    let start: u64 = start_s.parse().map_err(|_| ())?;
    let end = if end_s.is_empty() {
        total_size - 1
    } else {
        end_s.parse::<u64>().map_err(|_| ())?.min(total_size - 1)
    };

    if start >= total_size || start > end {
        return Err(());
    }
    Ok(Some((start, end)))
}

fn write_simple_response(stream: &mut TcpStream, status: &str, body: &str) {
    let bytes = body.as_bytes();
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        bytes.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.write_all(bytes);
    let _ = stream.flush();
}

fn handle_client(mut stream: TcpStream, expected_token: &str) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));

    let Ok(cloned) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(cloned);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
        return;
    }

    let mut parts = request_line.trim().split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    let mut range_header: Option<String> = None;
    loop {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let t = line.trim();
                if t.is_empty() {
                    break;
                }
                if let Some((k, v)) = t.split_once(':') {
                    if k.trim().eq_ignore_ascii_case("range") {
                        range_header = Some(v.trim().to_string());
                    }
                }
            }
        }
    }

    if method.eq_ignore_ascii_case("OPTIONS") {
        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
        let _ = stream.write_all(resp.as_bytes());
        let _ = stream.flush();
        return;
    }

    let is_head = method.eq_ignore_ascii_case("HEAD");
    if !method.eq_ignore_ascii_case("GET") && !is_head {
        write_simple_response(&mut stream, "405 Method Not Allowed", "Method not allowed");
        return;
    }

    let full_url = format!("http://127.0.0.1{target}");
    let Ok(parsed) = Url::parse(&full_url) else {
        write_simple_response(&mut stream, "400 Bad Request", "Invalid request URL");
        return;
    };

    let expected_path = format!("/{expected_token}/media");
    if parsed.path() != expected_path {
        write_simple_response(&mut stream, "403 Forbidden", "Invalid media token");
        return;
    }

    let file_path_str = parsed
        .query_pairs()
        .find(|(k, _)| k == "path")
        .map(|(_, v)| v.to_string())
        .unwrap_or_default();

    if file_path_str.is_empty() {
        write_simple_response(&mut stream, "400 Bad Request", "Missing path parameter");
        return;
    }

    let file_path = Path::new(&file_path_str);
    if !file_path.is_file() {
        write_simple_response(&mut stream, "404 Not Found", "Media file not found");
        return;
    }

    let Ok(mut file) = File::open(file_path) else {
        write_simple_response(&mut stream, "500 Internal Server Error", "Cannot open file");
        return;
    };
    let Ok(meta) = file.metadata() else {
        write_simple_response(&mut stream, "500 Internal Server Error", "Cannot stat file");
        return;
    };

    let total_size = meta.len();
    let mime = mime_type_for_path(file_path);

    let (status, start, end, include_content_range) = match range_header.as_deref() {
        Some(rh) => match parse_byte_range(rh, total_size) {
            Ok(Some((s, e))) => ("206 Partial Content", s, e, true),
            Ok(None) => (
                "200 OK",
                0,
                total_size.saturating_sub(1),
                false,
            ),
            Err(()) => {
                let resp = format!(
                    "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total_size}\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();
                return;
            }
        },
        None => ("200 OK", 0, total_size.saturating_sub(1), false),
    };

    let content_len = if total_size == 0 {
        0
    } else {
        end - start + 1
    };

    let range_line = if include_content_range {
        format!("Content-Range: bytes {start}-{end}/{total_size}\r\n")
    } else {
        String::new()
    };

    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nContent-Length: {content_len}\r\n{range_line}Accept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    );

    if stream.write_all(header.as_bytes()).is_err() {
        return;
    }

    if is_head || content_len == 0 {
        let _ = stream.flush();
        return;
    }

    if file.seek(SeekFrom::Start(start)).is_err() {
        return;
    }

    let mut remaining = content_len;
    let mut buf = vec![0u8; CHUNK_SIZE];
    while remaining > 0 {
        let to_read = (remaining as usize).min(CHUNK_SIZE);
        match file.read(&mut buf[..to_read]) {
            Ok(0) => break,
            Ok(n) => {
                if stream.write_all(&buf[..n]).is_err() {
                    break;
                }
                remaining -= n as u64;
            }
            Err(_) => break,
        }
    }
    let _ = stream.flush();
}

/// Starts a loopback-only HTTP/1.1 byte-range streaming server for local audio/video playback
/// and Web Audio decoding without loading multi-GB files into memory.
pub fn start_media_server() -> Result<MediaServerInfo, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to bind local media server: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read media server port: {e}"))?
        .port();

    let mut rand_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut rand_bytes);
    let token = hex::encode(rand_bytes);
    let base_url = format!("http://127.0.0.1:{port}/{token}");
    let thread_token = token.clone();

    thread::Builder::new()
        .name("remix-soup-media-server".to_string())
        .spawn(move || {
            for conn in listener.incoming() {
                let Ok(stream) = conn else {
                    continue;
                };
                let tok = thread_token.clone();
                thread::spawn(move || handle_client(stream, &tok));
            }
        })
        .map_err(|e| format!("Failed to spawn media server thread: {e}"))?;

    Ok(MediaServerInfo { base_url, token })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn maps_expected_mime_types() {
        assert_eq!(mime_type_for_path(Path::new("clip.MP4")), "video/mp4");
        assert_eq!(mime_type_for_path(Path::new("song.mp3")), "audio/mpeg");
        assert_eq!(mime_type_for_path(Path::new("stem.m4a")), "audio/mp4");
        assert_eq!(
            mime_type_for_path(Path::new("unknown.bin")),
            "application/octet-stream"
        );
    }

    #[test]
    fn parses_valid_and_invalid_ranges() {
        assert_eq!(parse_byte_range("bytes=0-9", 100), Ok(Some((0, 9))));
        assert_eq!(parse_byte_range("bytes=50-", 100), Ok(Some((50, 99))));
        assert_eq!(parse_byte_range("bytes=-10", 100), Ok(Some((90, 99))));
        assert_eq!(parse_byte_range("bytes=100-", 100), Err(()));
        assert_eq!(parse_byte_range("bytes=20-10", 100), Err(()));
    }

    #[test]
    fn serves_200_206_403_and_404_over_loopback() {
        let info = start_media_server().unwrap();
        let dir = std::env::temp_dir().join(format!("remix_soup_media_test_{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let sample = dir.join("test.mp3");
        fs::write(&sample, b"0123456789abcdef").unwrap();

        let encoded = url::form_urlencoded::byte_serialize(sample.to_string_lossy().as_bytes())
            .collect::<String>();

        let send_get = |path_q: &str, extra_hdr: &str| -> String {
            let addr = info.base_url.strip_prefix("http://").unwrap().split('/').next().unwrap();
            let mut s = TcpStream::connect(addr).unwrap();
            let req = format!("GET {path_q} HTTP/1.1\r\nHost: {addr}\r\n{extra_hdr}Connection: close\r\n\r\n");
            s.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            s.read_to_string(&mut resp).unwrap();
            resp
        };

        let r200 = send_get(&format!("/{}/media?path={encoded}", info.token), "");
        assert!(r200.starts_with("HTTP/1.1 200 OK"));
        assert!(r200.ends_with("0123456789abcdef"));

        let r206 = send_get(
            &format!("/{}/media?path={encoded}", info.token),
            "Range: bytes=4-7\r\n",
        );
        assert!(r206.starts_with("HTTP/1.1 206 Partial Content"));
        assert!(r206.contains("Content-Range: bytes 4-7/16"));
        assert!(r206.ends_with("4567"));

        let r403 = send_get(&format!("/wrongtoken/media?path={encoded}"), "");
        assert!(r403.starts_with("HTTP/1.1 403 Forbidden"));

        let r404 = send_get(&format!("/{}/media?path=does_not_exist.mp3", info.token), "");
        assert!(r404.starts_with("HTTP/1.1 404 Not Found"));

        let _ = fs::remove_dir_all(&dir);
    }
}
