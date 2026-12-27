use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use rand::RngCore;
use url::Url;

const CHUNK_SIZE: usize = 64 * 1024;
const MAX_CONCURRENT_CONNECTIONS: usize = 32;
const MAX_LINE_BYTES: usize = 4096;
const MAX_HEADER_LINES: usize = 64;
const MAX_TOTAL_HEADER_BYTES: usize = 8192;

struct ActiveConnGuard(Arc<AtomicUsize>);

impl Drop for ActiveConnGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

#[derive(Clone)]
pub struct MediaServerInfo {
    pub base_url: String,
    #[cfg_attr(not(test), allow(dead_code))]
    pub token: String,
}

pub fn is_allowed_media_extension(file_path: &Path) -> bool {
    let ext = file_path
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    matches!(
        ext.as_str(),
        "mp4" | "m4v" | "mov" | "webm" | "mkv" | "avi"
            | "mp3" | "wav" | "flac" | "m4a" | "aac" | "ogg"
            | "png" | "jpg" | "jpeg" | "webp"
    )
}

fn is_allowed_origin(origin: &str) -> bool {
    match origin {
        "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost" => true,
        #[cfg(debug_assertions)]
        "http://localhost:5173" | "http://127.0.0.1:5173" => true,
        _ => false,
    }
}

fn cors_origin_header(allowed_origin: Option<&str>) -> String {
    match allowed_origin {
        Some(origin) => format!("Access-Control-Allow-Origin: {origin}\r\nVary: Origin\r\n"),
        None => String::new(),
    }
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

fn write_simple_response(
    stream: &mut TcpStream,
    status: &str,
    body: &str,
    allowed_origin: Option<&str>,
) {
    let bytes = body.as_bytes();
    let cors = cors_origin_header(allowed_origin);
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\n{cors}Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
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
    let Ok(req_n) = (&mut reader).take(MAX_LINE_BYTES as u64).read_line(&mut request_line) else {
        return;
    };
    if req_n == 0 {
        return;
    }
    if req_n == MAX_LINE_BYTES && !request_line.ends_with('\n') {
        write_simple_response(&mut stream, "414 URI Too Long", "Request line too long", None);
        return;
    }

    let mut parts = request_line.trim().split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    let mut range_header: Option<String> = None;
    let mut origin_header: Option<String> = None;
    let mut total_header_bytes = 0usize;
    let mut header_lines = 0usize;

    loop {
        let mut line = String::new();
        match (&mut reader).take(MAX_LINE_BYTES as u64).read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if n == MAX_LINE_BYTES && !line.ends_with('\n') {
                    write_simple_response(
                        &mut stream,
                        "431 Request Header Fields Too Large",
                        "Header line too long",
                        None,
                    );
                    return;
                }
                header_lines += 1;
                total_header_bytes += n;
                if header_lines > MAX_HEADER_LINES || total_header_bytes > MAX_TOTAL_HEADER_BYTES {
                    write_simple_response(
                        &mut stream,
                        "431 Request Header Fields Too Large",
                        "Headers too large",
                        None,
                    );
                    return;
                }
                let t = line.trim();
                if t.is_empty() {
                    break;
                }
                if let Some((k, v)) = t.split_once(':') {
                    let key = k.trim();
                    let val = v.trim();
                    if key.eq_ignore_ascii_case("range") {
                        range_header = Some(val.to_string());
                    } else if key.eq_ignore_ascii_case("origin") {
                        origin_header = Some(val.to_string());
                    }
                }
            }
        }
    }

    let allowed_origin = match origin_header.as_deref() {
        Some(origin) if !is_allowed_origin(origin) => {
            write_simple_response(&mut stream, "403 Forbidden", "Forbidden origin", None);
            return;
        }
        Some(origin) => Some(origin),
        None => None,
    };

    let full_url = format!("http://127.0.0.1{target}");
    let Ok(parsed) = Url::parse(&full_url) else {
        write_simple_response(&mut stream, "400 Bad Request", "Invalid request URL", allowed_origin);
        return;
    };

    let expected_path = format!("/{expected_token}/media");
    if parsed.path() != expected_path {
        write_simple_response(&mut stream, "403 Forbidden", "Invalid media token", allowed_origin);
        return;
    }

    if method.eq_ignore_ascii_case("OPTIONS") {
        let cors = cors_origin_header(allowed_origin);
        let resp = format!(
            "HTTP/1.1 204 No Content\r\n{cors}Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        );
        let _ = stream.write_all(resp.as_bytes());
        let _ = stream.flush();
        return;
    }

    let is_head = method.eq_ignore_ascii_case("HEAD");
    if !method.eq_ignore_ascii_case("GET") && !is_head {
        write_simple_response(
            &mut stream,
            "405 Method Not Allowed",
            "Method not allowed",
            allowed_origin,
        );
        return;
    }

    let file_path_str = parsed
        .query_pairs()
        .find(|(k, _)| k == "path")
        .map(|(_, v)| v.to_string())
        .unwrap_or_default();

    if file_path_str.is_empty() {
        write_simple_response(
            &mut stream,
            "400 Bad Request",
            "Missing path parameter",
            allowed_origin,
        );
        return;
    }

    let file_path = Path::new(&file_path_str);
    if !is_allowed_media_extension(file_path) {
        write_simple_response(
            &mut stream,
            "403 Forbidden",
            "File type not allowed",
            allowed_origin,
        );
        return;
    }
    if !file_path.is_file() {
        write_simple_response(
            &mut stream,
            "404 Not Found",
            "Media file not found",
            allowed_origin,
        );
        return;
    }

    let Ok(canonical_path) = fs::canonicalize(file_path) else {
        write_simple_response(
            &mut stream,
            "404 Not Found",
            "Media file not found",
            allowed_origin,
        );
        return;
    };
    if !is_allowed_media_extension(&canonical_path) || !canonical_path.is_file() {
        write_simple_response(
            &mut stream,
            "403 Forbidden",
            "Target media file not allowed",
            allowed_origin,
        );
        return;
    }

    let Ok(mut file) = File::open(&canonical_path) else {
        write_simple_response(
            &mut stream,
            "500 Internal Server Error",
            "Cannot open file",
            allowed_origin,
        );
        return;
    };
    let Ok(meta) = file.metadata() else {
        write_simple_response(
            &mut stream,
            "500 Internal Server Error",
            "Cannot stat file",
            allowed_origin,
        );
        return;
    };

    let total_size = meta.len();
    let mime = mime_type_for_path(&canonical_path);
    let cors = cors_origin_header(allowed_origin);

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
                    "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total_size}\r\n{cors}Content-Length: 0\r\nConnection: close\r\n\r\n"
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
        "HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nContent-Length: {content_len}\r\n{range_line}Accept-Ranges: bytes\r\n{cors}Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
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
    let active_conns = Arc::new(AtomicUsize::new(0));

    thread::Builder::new()
        .name("remix-soup-media-server".to_string())
        .spawn(move || {
            for conn in listener.incoming() {
                let Ok(mut stream) = conn else {
                    continue;
                };
                if active_conns.fetch_add(1, Ordering::SeqCst) >= MAX_CONCURRENT_CONNECTIONS {
                    active_conns.fetch_sub(1, Ordering::SeqCst);
                    write_simple_response(
                        &mut stream,
                        "503 Service Unavailable",
                        "Too many concurrent connections",
                        None,
                    );
                    continue;
                }
                let guard = ActiveConnGuard(Arc::clone(&active_conns));
                let tok = thread_token.clone();
                thread::spawn(move || {
                    let _guard = guard;
                    handle_client(stream, &tok);
                });
            }
        })
        .map_err(|e| format!("Failed to spawn media server thread: {e}"))?;

    Ok(MediaServerInfo { base_url, token })
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let secret = dir.join("secret.txt");
        fs::write(&secret, b"top-secret").unwrap();

        let encoded = url::form_urlencoded::byte_serialize(sample.to_string_lossy().as_bytes())
            .collect::<String>();
        let encoded_txt =
            url::form_urlencoded::byte_serialize(secret.to_string_lossy().as_bytes())
                .collect::<String>();

        let send_req = |method: &str, path_q: &str, extra_hdr: &str| -> String {
            let addr = info.base_url.strip_prefix("http://").unwrap().split('/').next().unwrap();
            let mut s = TcpStream::connect(addr).unwrap();
            let req = format!("{method} {path_q} HTTP/1.1\r\nHost: {addr}\r\n{extra_hdr}Connection: close\r\n\r\n");
            s.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            s.read_to_string(&mut resp).unwrap();
            resp
        };

        let r200 = send_req("GET", &format!("/{}/media?path={encoded}", info.token), "");
        assert!(r200.starts_with("HTTP/1.1 200 OK"));
        assert!(r200.ends_with("0123456789abcdef"));
        assert!(!r200.contains("Access-Control-Allow-Origin: *"));

        let r_origin = send_req(
            "GET",
            &format!("/{}/media?path={encoded}", info.token),
            "Origin: http://tauri.localhost\r\n",
        );
        assert!(r_origin.starts_with("HTTP/1.1 200 OK"));
        assert!(r_origin.contains("Access-Control-Allow-Origin: http://tauri.localhost"));

        let r_evil_origin = send_req(
            "GET",
            &format!("/{}/media?path={encoded}", info.token),
            "Origin: https://evil.example\r\n",
        );
        assert!(r_evil_origin.starts_with("HTTP/1.1 403 Forbidden"));

        let r_txt = send_req("GET", &format!("/{}/media?path={encoded_txt}", info.token), "");
        assert!(r_txt.starts_with("HTTP/1.1 403 Forbidden"));

        let r_opt_unauth = send_req("OPTIONS", &format!("/wrongtoken/media?path={encoded}"), "");
        assert!(r_opt_unauth.starts_with("HTTP/1.1 403 Forbidden"));

        let r206 = send_req(
            "GET",
            &format!("/{}/media?path={encoded}", info.token),
            "Range: bytes=4-7\r\n",
        );
        assert!(r206.starts_with("HTTP/1.1 206 Partial Content"));
        assert!(r206.contains("Content-Range: bytes 4-7/16"));
        assert!(r206.ends_with("4567"));

        let r403 = send_req("GET", &format!("/wrongtoken/media?path={encoded}"), "");
        assert!(r403.starts_with("HTTP/1.1 403 Forbidden"));

        let r404 = send_req("GET", &format!("/{}/media?path=does_not_exist.mp3", info.token), "");
        assert!(r404.starts_with("HTTP/1.1 404 Not Found"));

        let _ = fs::remove_dir_all(&dir);
    }
}
