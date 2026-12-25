use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

const APP_DATA_FOLDER_NAME: &str = "vdj-video-nle";

/// Resolves Remix Soup's persistent data directory matching Electron's `app.getPath('userData')`:
/// - Windows: `%APPDATA%\vdj-video-nle`
/// - macOS: `~/Library/Application Support/vdj-video-nle`
/// - Linux: `$XDG_CONFIG_HOME/vdj-video-nle` or `~/.config/vdj-video-nle`
pub fn app_data_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| home_dir().map(|h| h.join("AppData").join("Roaming")));

    #[cfg(target_os = "macos")]
    let base = home_dir().map(|h| h.join("Library").join("Application Support"));

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty())
        .or_else(|| home_dir().map(|h| h.join(".config")));

    let dir = base
        .unwrap_or_else(std::env::temp_dir)
        .join(APP_DATA_FOLDER_NAME);
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn home_dir() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Some(p) = std::env::var_os("USERPROFILE") {
            if !p.is_empty() {
                return Some(PathBuf::from(p));
            }
        }
        let drive = std::env::var_os("HOMEDRIVE");
        let path = std::env::var_os("HOMEPATH");
        if let (Some(d), Some(p)) = (drive, path) {
            let mut full = PathBuf::from(d);
            full.push(p);
            return Some(full);
        }
        None
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var_os("HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    }
}

/// Normalizes slashes and resolves `.` / `..` segments lexically without requiring disk existence.
pub fn normalize_path_str(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    #[cfg(target_os = "windows")]
    let sep = '\\';
    #[cfg(not(target_os = "windows"))]
    let sep = '/';

    // Preserve Windows drive/UNC semantics even if tested cross-platform
    let replaced: String = if cfg!(target_os = "windows") {
        trimmed.replace('/', "\\")
    } else {
        trimmed.to_string()
    };

    let path = Path::new(&replaced);
    let mut parts: Vec<String> = Vec::new();
    let mut prefix = String::new();
    let mut has_root = false;

    for comp in path.components() {
        match comp {
            Component::Prefix(p) => {
                prefix = p.as_os_str().to_string_lossy().to_string();
            }
            Component::RootDir => {
                has_root = true;
            }
            Component::CurDir => {}
            Component::ParentDir => {
                if let Some(last) = parts.last() {
                    if last != ".." {
                        parts.pop();
                        continue;
                    }
                }
                if !has_root {
                    parts.push("..".to_string());
                }
            }
            Component::Normal(seg) => {
                parts.push(seg.to_string_lossy().to_string());
            }
        }
    }

    let mut out = String::new();
    out.push_str(&prefix);
    if has_root {
        out.push(sep);
    }
    out.push_str(&parts.join(&sep.to_string()));
    if out.is_empty() {
        replaced
    } else {
        out
    }
}

/// Writes a text file atomically via a same-directory `.tmp` file + `sync_all` + rename.
/// Prevents VirtualDJ's live folder watcher from reading a 0-byte or locked `.vdjedit`.
pub fn write_text_file_atomic(target: &Path, content: &str) -> Result<(), String> {
    let dir = target
        .parent()
        .ok_or_else(|| format!("Invalid target path: {}", target.display()))?;
    if !dir.as_os_str().is_empty() {
        fs::create_dir_all(dir)
            .map_err(|e| format!("Failed to create directory {}: {e}", dir.display()))?;
    }
    let base = target
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tmp_path = dir.join(format!(".{base}.{}.{ts}.tmp", std::process::id()));

    let write_res = (|| -> Result<(), String> {
        let mut file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&tmp_path)
            .map_err(|e| format!("Failed to open temp file {}: {e}", tmp_path.display()))?;
        file.write_all(content.as_bytes())
            .map_err(|e| format!("Failed to write temp file: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("Failed to flush temp file: {e}"))?;
        drop(file);

        // On Windows, fs::rename replaces existing target cleanly on modern NTFS; fallback remove+rename if needed.
        if let Err(err) = fs::rename(&tmp_path, target) {
            #[cfg(target_os = "windows")]
            {
                if target.exists() {
                    let _ = fs::remove_file(target);
                }
                fs::rename(&tmp_path, target).map_err(|e2| {
                    format!("Failed to replace {}: {err} / {e2}", target.display())
                })?;
                return Ok(());
            }
            #[cfg(not(target_os = "windows"))]
            {
                return Err(format!(
                    "Failed to rename {} to {}: {err}",
                    tmp_path.display(),
                    target.display()
                ));
            }
        }
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    write_res
}

/// Prevents Windows console windows from flashing when spawning helper binaries.
pub fn configure_hidden_command(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

/// Locates `ffmpeg` or `ffprobe` across Windows (WinGet, PATH, WindowsApps) and Unix (PATH, Homebrew).
pub fn find_ffmpeg_tool(tool_name: &str) -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        let exe = format!("{tool_name}.exe");
        let local_app_data = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .or_else(|| home_dir().map(|h| h.join("AppData").join("Local")));

        // 1. Prefer real WinGet FFmpeg binaries first (avoids WindowsApps reparse-point quirks)
        if let Some(ref lad) = local_app_data {
            let winget_pkgs = lad.join("Microsoft").join("WinGet").join("Packages");
            if let Ok(entries) = fs::read_dir(&winget_pkgs) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_lowercase();
                    if !name.contains("ffmpeg") {
                        continue;
                    }
                    let base = entry.path();
                    if let Ok(subs) = fs::read_dir(&base) {
                        for sub in subs.flatten() {
                            let candidate = sub.path().join("bin").join(&exe);
                            if candidate.is_file() {
                                return Some(candidate.to_string_lossy().to_string());
                            }
                        }
                    }
                }
            }
        }

        // 2. Check PATH via where.exe (preferring non-WindowsApps first)
        let mut cmd = Command::new("where.exe");
        cmd.arg(tool_name);
        configure_hidden_command(&mut cmd);
        if let Ok(out) = cmd.output() {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                let paths: Vec<String> = text
                    .lines()
                    .map(|l| l.trim().to_string())
                    .filter(|l| l.to_lowercase().ends_with(&exe) && Path::new(l).is_file())
                    .collect();
                if let Some(direct) = paths
                    .iter()
                    .find(|p| !p.to_lowercase().contains("windowsapps"))
                {
                    return Some(direct.clone());
                }
                if let Some(first) = paths.first() {
                    return Some(first.clone());
                }
            }
        }

        if let Some(ref lad) = local_app_data {
            let win_apps = lad.join("Microsoft").join("WindowsApps").join(&exe);
            if win_apps.is_file() {
                return Some(win_apps.to_string_lossy().to_string());
            }
        }
        None
    }

    #[cfg(not(target_os = "windows"))]
    {
        for prefix in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
            let candidate = Path::new(prefix).join(tool_name);
            if candidate.is_file() {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
        if let Ok(out) = Command::new("which").arg(tool_name).output() {
            if out.status.success() {
                let found = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !found.is_empty() && Path::new(&found).is_file() {
                    return Some(found);
                }
            }
        }
        None
    }
}

/// Formats current local wall-clock timestamp as `YYYYMMDD-HHMMSS` for backup filenames.
pub fn local_backup_timestamp() -> String {
    chrono::Local::now().format("%Y%m%d-%H%M%S").to_string()
}

/// Extracts drive letter tag (`C`, `D`, ...) or `LOCAL` on Unix / non-drive paths.
pub fn drive_tag_for_path(path_str: &str) -> String {
    let bytes = path_str.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        (bytes[0] as char).to_ascii_uppercase().to_string()
    } else {
        "LOCAL".to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_file_atomically_and_replaces() {
        let dir = std::env::temp_dir().join(format!("remix_soup_paths_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let file = dir.join("sample.vdjedit");
        write_text_file_atomic(&file, "<edit>v1</edit>").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "<edit>v1</edit>");
        write_text_file_atomic(&file, "<edit>v2</edit>").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "<edit>v2</edit>");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn derives_drive_tags() {
        assert_eq!(drive_tag_for_path("D:\\VirtualDJ\\extra.db"), "D");
        assert_eq!(drive_tag_for_path("c:\\music\\song.mp3"), "C");
        assert_eq!(drive_tag_for_path("/home/user/VirtualDJ/extra.db"), "LOCAL");
    }
}
