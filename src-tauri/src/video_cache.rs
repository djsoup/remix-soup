use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use crate::paths::{app_data_dir, configure_hidden_command, find_ffmpeg_tool, normalize_path_str};

const VIDEO_CACHE_MAX_BYTES: u64 = 4 * 1024 * 1024 * 1024; // 4 GiB

pub(crate) fn prune_video_cache_dir(
    cache_dir: &Path,
    max_bytes: u64,
    protect: Option<&Path>,
) -> usize {
    let Ok(read_dir) = fs::read_dir(cache_dir) else {
        return 0;
    };
    let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total_bytes: u64 = 0;

    for entry in read_dir.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.ends_with(".mp4") || name.ends_with(".tmp.mp4") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let len = meta.len();
        total_bytes = total_bytes.saturating_add(len);
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        files.push((path, len, modified));
    }

    if total_bytes <= max_bytes {
        return 0;
    }

    files.sort_by(|a, b| a.2.cmp(&b.2).then_with(|| a.0.cmp(&b.0)));

    let mut removed = 0usize;
    for (path, len, _) in files {
        if total_bytes <= max_bytes {
            break;
        }
        if protect.map(|p| p == path.as_path()).unwrap_or(false) {
            continue;
        }
        if fs::remove_file(&path).is_ok() {
            total_bytes = total_bytes.saturating_sub(len);
            removed += 1;
        }
    }
    removed
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum CacheQuality {
    #[serde(rename = "540p")]
    P540,
    #[serde(rename = "720p")]
    P720,
    #[serde(rename = "1080p")]
    P1080,
}

impl CacheQuality {
    fn as_str(&self) -> &'static str {
        match self {
            CacheQuality::P540 => "540p",
            CacheQuality::P720 => "720p",
            CacheQuality::P1080 => "1080p",
        }
    }

    fn height(&self) -> u32 {
        match self {
            CacheQuality::P540 => 540,
            CacheQuality::P720 => 720,
            CacheQuality::P1080 => 1080,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CacheItemStatus {
    Idle,
    Queued,
    Caching,
    Ready,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoCacheEntry {
    pub source_path: String,
    pub proxy_path: Option<String>,
    pub status: CacheItemStatus,
    pub progress: u32,
    pub proxy_size_bytes: u64,
    pub quality: CacheQuality,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoCacheSummary {
    pub ffmpeg_available: bool,
    pub ffmpeg_path: Option<String>,
    pub cache_dir: String,
    pub quality: CacheQuality,
    pub total_files: usize,
    pub total_bytes: u64,
    pub entries: HashMap<String, VideoCacheEntry>,
}

pub fn parse_ffmpeg_time_to_seconds(line: &str) -> Option<f64> {
    let re = Regex::new(r"time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)").ok()?;
    let caps = re.captures(line)?;
    let h: f64 = caps[1].parse().ok()?;
    let m: f64 = caps[2].parse().ok()?;
    let s: f64 = caps[3].parse().ok()?;
    Some(h * 3600.0 + m * 60.0 + s)
}

pub fn parse_ffmpeg_duration_to_seconds(line: &str) -> Option<f64> {
    let re = Regex::new(r"Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)").ok()?;
    let caps = re.captures(line)?;
    let h: f64 = caps[1].parse().ok()?;
    let m: f64 = caps[2].parse().ok()?;
    let s: f64 = caps[3].parse().ok()?;
    Some(h * 3600.0 + m * 60.0 + s)
}

struct CacheInner {
    quality: CacheQuality,
    entries: HashMap<String, VideoCacheEntry>,
    queue: VecDeque<String>,
    active_source: Option<String>,
    worker_running: bool,
    app_handle: Option<AppHandle>,
}

#[derive(Clone)]
pub struct VideoCacheManager {
    ffmpeg_path: Option<String>,
    cache_dir: PathBuf,
    inner: Arc<Mutex<CacheInner>>,
    active_proc: Arc<Mutex<Option<Child>>>,
}

impl VideoCacheManager {
    pub fn new() -> Self {
        let cache_dir = app_data_dir().join("video-cache");
        let _ = fs::create_dir_all(&cache_dir);
        let _ = prune_video_cache_dir(&cache_dir, VIDEO_CACHE_MAX_BYTES, None);
        Self {
            ffmpeg_path: find_ffmpeg_tool("ffmpeg"),
            cache_dir,
            inner: Arc::new(Mutex::new(CacheInner {
                quality: CacheQuality::P720,
                entries: HashMap::new(),
                queue: VecDeque::new(),
                active_source: None,
                worker_running: false,
                app_handle: None,
            })),
            active_proc: Arc::new(Mutex::new(None)),
        }
    }

    pub fn set_app_handle(&self, handle: AppHandle) {
        self.inner.lock().unwrap().app_handle = Some(handle);
    }

    fn compute_proxy_path(&self, source_path: &str, quality: &CacheQuality) -> Option<(PathBuf, bool, u64)> {
        let meta = fs::metadata(source_path).ok()?;
        let mt = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let key = format!(
            "{}|{}|{}|{}|v1",
            normalize_path_str(source_path).to_lowercase(),
            meta.len(),
            mt,
            quality.as_str()
        );
        let mut hasher = Sha256::new();
        hasher.update(key.as_bytes());
        let hash20 = &hex::encode(hasher.finalize())[..20];
        let proxy_path = self
            .cache_dir
            .join(format!("proxy_{}_{hash20}.mp4", quality.as_str()));
        if let Ok(pst) = fs::metadata(&proxy_path) {
            if pst.len() > 4096 {
                return Some((proxy_path, true, pst.len()));
            }
        }
        Some((proxy_path, false, 0))
    }

    fn check_or_register_locked(&self, inner: &mut CacheInner, source_path: &str) -> VideoCacheEntry {
        let Some((proxy_path, exists, size)) = self.compute_proxy_path(source_path, &inner.quality) else {
            let err = VideoCacheEntry {
                source_path: source_path.to_string(),
                proxy_path: None,
                status: CacheItemStatus::Error,
                progress: 0,
                proxy_size_bytes: 0,
                quality: inner.quality.clone(),
                error: Some("Source file not found on disk".to_string()),
            };
            inner.entries.insert(source_path.to_string(), err.clone());
            return err;
        };

        if exists {
            let ready = VideoCacheEntry {
                source_path: source_path.to_string(),
                proxy_path: Some(proxy_path.to_string_lossy().to_string()),
                status: CacheItemStatus::Ready,
                progress: 100,
                proxy_size_bytes: size,
                quality: inner.quality.clone(),
                error: None,
            };
            inner.entries.insert(source_path.to_string(), ready.clone());
            return ready;
        }

        if let Some(existing) = inner.entries.get(source_path) {
            if matches!(
                existing.status,
                CacheItemStatus::Queued | CacheItemStatus::Caching
            ) {
                return existing.clone();
            }
        }

        let idle = VideoCacheEntry {
            source_path: source_path.to_string(),
            proxy_path: None,
            status: CacheItemStatus::Idle,
            progress: 0,
            proxy_size_bytes: 0,
            quality: inner.quality.clone(),
            error: None,
        };
        inner.entries.insert(source_path.to_string(), idle.clone());
        idle
    }

    fn build_summary_locked(&self, inner: &CacheInner) -> VideoCacheSummary {
        let mut total_files = 0usize;
        let mut total_bytes = 0u64;
        if let Ok(entries) = fs::read_dir(&self.cache_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.ends_with(".mp4") || name.ends_with(".tmp.mp4") {
                    continue;
                }
                if let Ok(st) = entry.metadata() {
                    total_files += 1;
                    total_bytes += st.len();
                }
            }
        }

        VideoCacheSummary {
            ffmpeg_available: self.ffmpeg_path.is_some(),
            ffmpeg_path: self.ffmpeg_path.clone(),
            cache_dir: self.cache_dir.to_string_lossy().to_string(),
            quality: inner.quality.clone(),
            total_files,
            total_bytes,
            entries: inner.entries.clone(),
        }
    }

    fn emit_summary(&self) {
        let (handle, summary) = {
            let inner = self.inner.lock().unwrap();
            (inner.app_handle.clone(), self.build_summary_locked(&inner))
        };
        if let Some(app) = handle {
            let _ = app.emit("cache:updated", &summary);
        }
    }

    pub fn get_summary(&self) -> VideoCacheSummary {
        let inner = self.inner.lock().unwrap();
        self.build_summary_locked(&inner)
    }

    pub fn inspect_sources(&self, source_paths: Vec<String>) -> VideoCacheSummary {
        let summary = {
            let mut inner = self.inner.lock().unwrap();
            for raw in source_paths {
                if !raw.is_empty() {
                    self.check_or_register_locked(&mut inner, &raw);
                }
            }
            self.build_summary_locked(&inner)
        };
        self.emit_summary();
        summary
    }

    pub fn set_quality(&self, quality: CacheQuality) -> VideoCacheSummary {
        let changed = {
            let inner = self.inner.lock().unwrap();
            inner.quality != quality
        };
        if changed {
            self.cancel_queue();
            let mut inner = self.inner.lock().unwrap();
            inner.quality = quality;
            let sources: Vec<String> = inner.entries.keys().cloned().collect();
            inner.entries.clear();
            for s in sources {
                self.check_or_register_locked(&mut inner, &s);
            }
            drop(inner);
            self.emit_summary();
        }
        self.get_summary()
    }

    pub fn cancel_queue(&self) -> VideoCacheSummary {
        {
            let mut inner = self.inner.lock().unwrap();
            inner.queue.clear();
            if let Some(active) = inner.active_source.take() {
                if let Some(entry) = inner.entries.get_mut(&active) {
                    if entry.status == CacheItemStatus::Caching {
                        entry.status = CacheItemStatus::Idle;
                        entry.progress = 0;
                    }
                }
            }
            for entry in inner.entries.values_mut() {
                if entry.status == CacheItemStatus::Queued {
                    entry.status = CacheItemStatus::Idle;
                }
            }
        }
        if let Some(mut child) = self.active_proc.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.emit_summary();
        self.get_summary()
    }

    pub fn clear_cache(&self) -> VideoCacheSummary {
        self.cancel_queue();
        if let Ok(entries) = fs::read_dir(&self.cache_dir) {
            for entry in entries.flatten() {
                let _ = fs::remove_file(entry.path());
            }
        }
        {
            let mut inner = self.inner.lock().unwrap();
            for entry in inner.entries.values_mut() {
                entry.status = CacheItemStatus::Idle;
                entry.proxy_path = None;
                entry.progress = 0;
                entry.proxy_size_bytes = 0;
                entry.error = None;
            }
        }
        self.emit_summary();
        self.get_summary()
    }

    pub fn request_cache(&self, source_paths: Vec<String>) -> VideoCacheSummary {
        let should_spawn = {
            let mut inner = self.inner.lock().unwrap();
            for raw in source_paths {
                if raw.is_empty() {
                    continue;
                }
                let entry = self.check_or_register_locked(&mut inner, &raw);
                if entry.status == CacheItemStatus::Ready {
                    continue;
                }
                if self.ffmpeg_path.is_none() {
                    if let Some(e) = inner.entries.get_mut(&raw) {
                        e.status = CacheItemStatus::Error;
                        e.error = Some("FFmpeg not found on system".to_string());
                    }
                    continue;
                }
                if !matches!(
                    entry.status,
                    CacheItemStatus::Caching | CacheItemStatus::Queued
                ) {
                    if let Some(e) = inner.entries.get_mut(&raw) {
                        e.status = CacheItemStatus::Queued;
                        e.progress = 0;
                        e.error = None;
                    }
                    if !inner.queue.contains(&raw) {
                        inner.queue.push_back(raw);
                    }
                }
            }
            if !inner.worker_running && !inner.queue.is_empty() && self.ffmpeg_path.is_some() {
                inner.worker_running = true;
                true
            } else {
                false
            }
        };

        self.emit_summary();
        if should_spawn {
            let mgr = self.clone();
            thread::Builder::new()
                .name("remix-soup-video-cache".to_string())
                .spawn(move || mgr.run_worker())
                .ok();
        }
        self.get_summary()
    }

    fn run_worker(&self) {
        loop {
            let Some((next_source, quality, ffmpeg_bin)) = ({
                let mut inner = self.inner.lock().unwrap();
                match (inner.queue.pop_front(), self.ffmpeg_path.clone()) {
                    (Some(src), Some(ff)) => Some((src, inner.quality.clone(), ff)),
                    _ => {
                        inner.worker_running = false;
                        inner.active_source = None;
                        None
                    }
                }
            }) else {
                break;
            };

            let Some((proxy_path, exists, size)) = self.compute_proxy_path(&next_source, &quality) else {
                continue;
            };
            if exists {
                {
                    let mut inner = self.inner.lock().unwrap();
                    if let Some(e) = inner.entries.get_mut(&next_source) {
                        e.status = CacheItemStatus::Ready;
                        e.proxy_path = Some(proxy_path.to_string_lossy().to_string());
                        e.progress = 100;
                        e.proxy_size_bytes = size;
                        e.error = None;
                    }
                }
                self.emit_summary();
                continue;
            }

            let tmp_path = PathBuf::from(format!("{}.tmp.mp4", proxy_path.to_string_lossy()));
            let _ = fs::remove_file(&tmp_path);

            {
                let mut inner = self.inner.lock().unwrap();
                inner.active_source = Some(next_source.clone());
                if let Some(e) = inner.entries.get_mut(&next_source) {
                    e.status = CacheItemStatus::Caching;
                    e.progress = 1;
                    e.error = None;
                }
            }
            self.emit_summary();

            let target_h = quality.height();
            let mut cmd = Command::new(&ffmpeg_bin);
            cmd.args([
                "-y",
                "-hide_banner",
                "-i",
                &next_source,
                "-vf",
                &format!("scale=-2:'min({target_h},ih)'"),
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-tune",
                "fastdecode",
                "-g",
                "10",
                "-keyint_min",
                "10",
                "-bf",
                "0",
                "-pix_fmt",
                "yuv420p",
                "-crf",
                "22",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                &tmp_path.to_string_lossy(),
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
            configure_hidden_command(&mut cmd);

            let mut child = match cmd.spawn() {
                Ok(c) => c,
                Err(err) => {
                    let mut inner = self.inner.lock().unwrap();
                    inner.active_source = None;
                    if let Some(e) = inner.entries.get_mut(&next_source) {
                        e.status = CacheItemStatus::Error;
                        e.error = Some(err.to_string());
                    }
                    drop(inner);
                    self.emit_summary();
                    continue;
                }
            };

            let stderr = child.stderr.take();
            *self.active_proc.lock().unwrap() = Some(child);

            let last_stderr = Arc::new(Mutex::new(String::new()));
            let stderr_handle = stderr.map(|pipe| {
                let mgr_ref = self.clone();
                let src_ref = next_source.clone();
                let err_tail = last_stderr.clone();
                thread::spawn(move || {
                    let reader = BufReader::new(pipe);
                    let mut total_dur = 0.0f64;
                    let mut last_emit = Instant::now() - Duration::from_secs(1);
                    for line_res in reader.split(b'\r') {
                        let Ok(bytes) = line_res else {
                            break;
                        };
                        let chunk = String::from_utf8_lossy(&bytes);
                        for line in chunk.lines() {
                            let trimmed = line.trim();
                            if !trimmed.is_empty() {
                                *err_tail.lock().unwrap() = trimmed.to_string();
                            }
                            if total_dur <= 0.0 {
                                if let Some(d) = parse_ffmpeg_duration_to_seconds(trimmed) {
                                    if d > 0.0 {
                                        total_dur = d;
                                    }
                                }
                            }
                            if total_dur > 0.0 {
                                if let Some(cur) = parse_ffmpeg_time_to_seconds(trimmed) {
                                    let pct = ((cur / total_dur) * 100.0).round().clamp(1.0, 99.0) as u32;
                                    if last_emit.elapsed() >= Duration::from_millis(250) {
                                        let mut changed = false;
                                        {
                                            let mut inner = mgr_ref.inner.lock().unwrap();
                                            if let Some(e) = inner.entries.get_mut(&src_ref) {
                                                if e.status == CacheItemStatus::Caching && e.progress != pct {
                                                    e.progress = pct;
                                                    changed = true;
                                                }
                                            }
                                        }
                                        if changed {
                                            last_emit = Instant::now();
                                            mgr_ref.emit_summary();
                                        }
                                    }
                                }
                            }
                        }
                    }
                })
            });

            let exit_code: Option<i32> = loop {
                let status_res = {
                    let mut guard = self.active_proc.lock().unwrap();
                    match guard.as_mut() {
                        Some(c) => match c.try_wait() {
                            Ok(Some(st)) => {
                                guard.take();
                                Some(st.code())
                            }
                            Ok(None) => None,
                            Err(_) => {
                                guard.take();
                                Some(None)
                            }
                        },
                        None => Some(None),
                    }
                };
                if let Some(code) = status_res {
                    break code;
                }
                thread::sleep(Duration::from_millis(80));
            };

            if let Some(h) = stderr_handle {
                let _ = h.join();
            }

            let mut should_prune = false;
            {
                let mut inner = self.inner.lock().unwrap();
                inner.active_source = None;
                if exit_code == Some(0) && tmp_path.is_file() {
                    match fs::rename(&tmp_path, &proxy_path).and_then(|_| fs::metadata(&proxy_path)) {
                        Ok(pst) => {
                            should_prune = true;
                            if let Some(e) = inner.entries.get_mut(&next_source) {
                                e.status = CacheItemStatus::Ready;
                                e.proxy_path = Some(proxy_path.to_string_lossy().to_string());
                                e.progress = 100;
                                e.proxy_size_bytes = pst.len();
                                e.error = None;
                            }
                        }
                        Err(err) => {
                            if let Some(e) = inner.entries.get_mut(&next_source) {
                                e.status = CacheItemStatus::Error;
                                e.error = Some(err.to_string());
                            }
                        }
                    }
                } else {
                    let _ = fs::remove_file(&tmp_path);
                    let tail = last_stderr.lock().unwrap().clone();
                    if let Some(e) = inner.entries.get_mut(&next_source) {
                        if e.status == CacheItemStatus::Caching {
                            e.status = CacheItemStatus::Error;
                            e.progress = 0;
                            e.error = Some(if !tail.is_empty() {
                                tail
                            } else {
                                format!("FFmpeg exited with code {}", exit_code.unwrap_or(-1))
                            });
                        }
                    }
                }
            }
            if should_prune {
                let _ = prune_video_cache_dir(&self.cache_dir, VIDEO_CACHE_MAX_BYTES, Some(&proxy_path));
            }
            self.emit_summary();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn parses_ffmpeg_duration_and_time() {
        assert!((parse_ffmpeg_duration_to_seconds("Duration: 00:03:25.50, start: 0.0").unwrap() - 205.5).abs() < 0.01);
        assert!((parse_ffmpeg_time_to_seconds("frame=120 time=00:01:02.25 bitrate=1200k").unwrap() - 62.25).abs() < 0.01);
        assert!(parse_ffmpeg_time_to_seconds("no time here").is_none());
    }

    #[test]
    fn prunes_oldest_video_cache_entries_over_limit() {
        let dir = std::env::temp_dir().join(format!(
            "remix-soup-video-cache-test-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let make_file = |name: &str, bytes: usize, secs: u64| {
            let p = dir.join(name);
            let mut f = fs::File::create(&p).unwrap();
            f.write_all(&vec![0u8; bytes]).unwrap();
            f.set_modified(UNIX_EPOCH + Duration::from_secs(secs)).unwrap();
            p
        };

        let protected = make_file("proxy_720p_protected.mp4", 60, 100);
        let oldest = make_file("proxy_720p_oldest.mp4", 60, 200);
        let middle = make_file("proxy_720p_middle.mp4", 60, 300);
        let newest = make_file("proxy_720p_newest.mp4", 60, 400);

        let removed = prune_video_cache_dir(&dir, 120, Some(&protected));
        assert_eq!(removed, 2);
        assert!(protected.exists());
        assert!(!oldest.exists());
        assert!(!middle.exists());
        assert!(newest.exists());

        let _ = fs::remove_dir_all(&dir);
    }
}
