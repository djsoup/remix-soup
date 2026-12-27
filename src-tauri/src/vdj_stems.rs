use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use crate::paths::{app_data_dir, configure_hidden_command, find_ffmpeg_tool, normalize_path_str};

const STEMS_CACHE_MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024; // 2 GiB

fn stem_bundle_group_key(file_name: &str) -> Option<&str> {
    if !file_name.starts_with("stems_") || file_name.ends_with(".tmp.m4a") {
        return None;
    }
    file_name
        .strip_suffix("_acapella.m4a")
        .or_else(|| file_name.strip_suffix("_instrumental.m4a"))
}

pub(crate) fn prune_stems_cache_dir(
    cache_dir: &Path,
    max_bytes: u64,
    protect: &[&Path],
) -> usize {
    let Ok(read_dir) = fs::read_dir(cache_dir) else {
        return 0;
    };
    let mut groups: HashMap<String, (Vec<(PathBuf, u64)>, SystemTime)> = HashMap::new();
    let mut total_bytes: u64 = 0;

    for entry in read_dir.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(group_key) = stem_bundle_group_key(&name) else {
            continue;
        };
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let len = meta.len();
        total_bytes = total_bytes.saturating_add(len);
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        let entry_group = groups
            .entry(group_key.to_string())
            .or_insert_with(|| (Vec::new(), modified));
        if modified > entry_group.1 {
            entry_group.1 = modified;
        }
        entry_group.0.push((path, len));
    }

    if total_bytes <= max_bytes {
        return 0;
    }

    let mut sorted_groups: Vec<(String, Vec<(PathBuf, u64)>, SystemTime)> = groups
        .into_iter()
        .map(|(k, (files, mtime))| (k, files, mtime))
        .collect();
    sorted_groups.sort_by(|a, b| a.2.cmp(&b.2).then_with(|| a.0.cmp(&b.0)));

    let mut removed = 0usize;
    for (_, files, _) in sorted_groups {
        if total_bytes <= max_bytes {
            break;
        }
        let is_protected = files
            .iter()
            .any(|(p, _)| protect.iter().any(|prot| *prot == p.as_path()));
        if is_protected {
            continue;
        }
        for (path, len) in files {
            if fs::remove_file(&path).is_ok() {
                total_bytes = total_bytes.saturating_sub(len);
                removed += 1;
            }
        }
    }
    removed
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum StemStatus {
    None,
    Extracting,
    Ready,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StemBundleEntry {
    pub source_path: String,
    pub stems_file_path: Option<String>,
    pub status: StemStatus,
    pub available_tracks: Vec<String>,
    pub acapella_path: Option<String>,
    pub instrumental_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub(crate) struct ProbedAudioStream {
    pub(crate) audio_index: usize,
    pub(crate) title: String,
}

pub fn find_vdj_stems_file(source_path: &str) -> Option<String> {
    if source_path.trim().is_empty() {
        return None;
    }
    let direct = format!("{source_path}.vdjstems");
    if Path::new(&direct).is_file() {
        return Some(direct);
    }
    let p = Path::new(source_path);
    if let (Some(parent), Some(stem)) = (p.parent(), p.file_stem()) {
        let alt = parent.join(format!("{}.vdjstems", stem.to_string_lossy()));
        if alt.is_file() {
            return Some(alt.to_string_lossy().to_string());
        }
    }
    None
}

fn default_five_stem_layout() -> Vec<ProbedAudioStream> {
    vec![
        ProbedAudioStream { audio_index: 0, title: "vocal".to_string() },
        ProbedAudioStream { audio_index: 1, title: "hihat".to_string() },
        ProbedAudioStream { audio_index: 2, title: "bass".to_string() },
        ProbedAudioStream { audio_index: 3, title: "instruments".to_string() },
        ProbedAudioStream { audio_index: 4, title: "kick".to_string() },
    ]
}

pub(crate) fn probe_vdj_stems_streams(ffprobe_path: Option<&str>, stems_file_path: &str) -> Vec<ProbedAudioStream> {
    let Some(ffprobe) = ffprobe_path else {
        return default_five_stem_layout();
    };
    let mut cmd = Command::new(ffprobe);
    cmd.args([
        "-v",
        "error",
        "-select_streams",
        "a",
        "-show_entries",
        "stream=index:stream_tags=title",
        "-of",
        "json",
        stems_file_path,
    ])
    .stdin(Stdio::null())
    .stderr(Stdio::null());
    configure_hidden_command(&mut cmd);

    let Ok(out) = cmd.output() else {
        return default_five_stem_layout();
    };
    if !out.status.success() {
        return default_five_stem_layout();
    }
    let Ok(json) = serde_json::from_slice::<serde_json::Value>(&out.stdout) else {
        return default_five_stem_layout();
    };
    let Some(arr) = json.get("streams").and_then(|v| v.as_array()) else {
        return default_five_stem_layout();
    };
    if arr.is_empty() {
        return default_five_stem_layout();
    }
    arr.iter()
        .enumerate()
        .map(|(idx, s)| {
            let title = s
                .get("tags")
                .and_then(|t| t.get("title"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_lowercase();
            ProbedAudioStream {
                audio_index: idx,
                title: if title.is_empty() {
                    format!("stem_{idx}")
                } else {
                    title
                },
            }
        })
        .collect()
}

struct StemsInner {
    entries: HashMap<String, StemBundleEntry>,
    inflight: HashSet<String>,
    app_handle: Option<AppHandle>,
}

#[derive(Clone)]
pub struct VdjStemsManager {
    ffmpeg_path: Option<String>,
    ffprobe_path: Option<String>,
    cache_dir: PathBuf,
    inner: Arc<Mutex<StemsInner>>,
    active_procs: Arc<Mutex<HashMap<u64, Child>>>,
    next_proc_id: Arc<AtomicU64>,
    shutting_down: Arc<AtomicBool>,
}

impl VdjStemsManager {
    pub fn new() -> Self {
        let cache_dir = app_data_dir().join("stems-cache");
        let _ = fs::create_dir_all(&cache_dir);
        let _ = prune_stems_cache_dir(&cache_dir, STEMS_CACHE_MAX_BYTES, &[]);
        Self {
            ffmpeg_path: find_ffmpeg_tool("ffmpeg"),
            ffprobe_path: find_ffmpeg_tool("ffprobe"),
            cache_dir,
            inner: Arc::new(Mutex::new(StemsInner {
                entries: HashMap::new(),
                inflight: HashSet::new(),
                app_handle: None,
            })),
            active_procs: Arc::new(Mutex::new(HashMap::new())),
            next_proc_id: Arc::new(AtomicU64::new(1)),
            shutting_down: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn cancel_all(&self) {
        self.shutting_down.store(true, Ordering::SeqCst);
        let procs: Vec<Child> = {
            let mut guard = self.active_procs.lock().unwrap();
            guard.drain().map(|(_, child)| child).collect()
        };
        for mut child in procs {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    fn run_ffmpeg_cmd(&self, ffmpeg_bin: &str, args: &[String]) -> Result<(), String> {
        if self.shutting_down.load(Ordering::SeqCst) {
            return Err("Cancelled during app exit".to_string());
        }
        let mut cmd = Command::new(ffmpeg_bin);
        cmd.args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        configure_hidden_command(&mut cmd);

        let mut child = cmd.spawn().map_err(|e| e.to_string())?;
        let stderr = child.stderr.take();
        let stderr_tail = Arc::new(Mutex::new(Vec::<u8>::new()));
        let stderr_handle = stderr.map(|mut pipe| {
            let tail_ref = stderr_tail.clone();
            thread::spawn(move || {
                let mut buf = [0u8; 4096];
                while let Ok(n) = pipe.read(&mut buf) {
                    if n == 0 {
                        break;
                    }
                    let mut tail = tail_ref.lock().unwrap();
                    tail.extend_from_slice(&buf[..n]);
                    if tail.len() > 4096 {
                        let excess = tail.len() - 4096;
                        tail.drain(..excess);
                    }
                }
            })
        });

        let proc_id = self.next_proc_id.fetch_add(1, Ordering::Relaxed);
        {
            let mut guard = self.active_procs.lock().unwrap();
            guard.insert(proc_id, child);
        }
        // Re-check shutdown after registering so cancel_all() cannot miss this child
        if self.shutting_down.load(Ordering::SeqCst) {
            if let Some(mut c) = self.active_procs.lock().unwrap().remove(&proc_id) {
                let _ = c.kill();
                let _ = c.wait();
            }
            if let Some(h) = stderr_handle {
                let _ = h.join();
            }
            return Err("Cancelled during app exit".to_string());
        }

        let exit_status = loop {
            let status_opt = {
                let mut guard = self.active_procs.lock().unwrap();
                match guard.get_mut(&proc_id) {
                    Some(c) => match c.try_wait() {
                        Ok(Some(st)) => {
                            guard.remove(&proc_id);
                            Some(Some(st))
                        }
                        Ok(None) => None,
                        Err(_) => {
                            guard.remove(&proc_id);
                            Some(None)
                        }
                    },
                    None => Some(None),
                }
            };
            if let Some(st) = status_opt {
                break st;
            }
            thread::sleep(Duration::from_millis(60));
        };

        if let Some(h) = stderr_handle {
            let _ = h.join();
        }

        if self.shutting_down.load(Ordering::SeqCst) {
            return Err("Cancelled during app exit".to_string());
        }

        match exit_status {
            Some(st) if st.success() => Ok(()),
            Some(st) => {
                let bytes = stderr_tail.lock().unwrap();
                let stderr = String::from_utf8_lossy(&bytes);
                let tail: String = stderr
                    .chars()
                    .rev()
                    .take(400)
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect();
                Err(if tail.trim().is_empty() {
                    format!("FFmpeg exited with code {:?}", st.code())
                } else {
                    tail
                })
            }
            None => Err("FFmpeg exited unexpectedly".to_string()),
        }
    }

    pub fn set_app_handle(&self, handle: AppHandle) {
        self.inner.lock().unwrap().app_handle = Some(handle);
    }

    pub fn get_all_entries(&self) -> HashMap<String, StemBundleEntry> {
        self.inner.lock().unwrap().entries.clone()
    }

    fn emit(&self) {
        let (handle, snapshot) = {
            let inner = self.inner.lock().unwrap();
            (inner.app_handle.clone(), inner.entries.clone())
        };
        if let Some(app) = handle {
            let _ = app.emit("stems:updated", &snapshot);
        }
    }

    fn output_paths(&self, stems_file_path: &str) -> Option<(PathBuf, PathBuf, bool)> {
        let st = fs::metadata(stems_file_path).ok()?;
        let mt = st
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let key = format!(
            "{}|{}|{}|v1",
            normalize_path_str(stems_file_path).to_lowercase(),
            st.len(),
            mt
        );
        let mut hasher = Sha256::new();
        hasher.update(key.as_bytes());
        let hash20 = &hex::encode(hasher.finalize())[..20];
        let aca = self.cache_dir.join(format!("stems_{hash20}_acapella.m4a"));
        let inst = self
            .cache_dir
            .join(format!("stems_{hash20}_instrumental.m4a"));
        let both_exist = fs::metadata(&aca).map(|m| m.len() > 2048).unwrap_or(false)
            && fs::metadata(&inst).map(|m| m.len() > 2048).unwrap_or(false);
        Some((aca, inst, both_exist))
    }

    pub fn prepare_stems_sync(
        &self,
        source_path: &str,
        explicit_stems_path: Option<&str>,
    ) -> StemBundleEntry {
        if source_path.is_empty() {
            return StemBundleEntry {
                source_path: String::new(),
                stems_file_path: None,
                status: StemStatus::None,
                available_tracks: Vec::new(),
                acapella_path: None,
                instrumental_path: None,
                error: None,
            };
        }

        let stems_file_opt = explicit_stems_path
            .map(|s| s.to_string())
            .or_else(|| find_vdj_stems_file(source_path));
        let Some(stems_file) = stems_file_opt else {
            let none_entry = StemBundleEntry {
                source_path: source_path.to_string(),
                stems_file_path: None,
                status: StemStatus::None,
                available_tracks: Vec::new(),
                acapella_path: None,
                instrumental_path: None,
                error: None,
            };
            self.inner
                .lock()
                .unwrap()
                .entries
                .insert(source_path.to_string(), none_entry.clone());
            self.emit();
            return none_entry;
        };

        {
            let mut inner = self.inner.lock().unwrap();
            if let Some(existing) = inner.entries.get(source_path) {
                if existing.status == StemStatus::Ready
                    && existing.stems_file_path.as_deref() == Some(stems_file.as_str())
                    && existing
                        .acapella_path
                        .as_deref()
                        .map(|p| Path::new(p).is_file())
                        .unwrap_or(false)
                    && existing
                        .instrumental_path
                        .as_deref()
                        .map(|p| Path::new(p).is_file())
                        .unwrap_or(false)
                {
                    return existing.clone();
                }
            }
            if explicit_stems_path.is_none() && inner.inflight.contains(source_path) {
                return inner
                    .entries
                    .get(source_path)
                    .cloned()
                    .unwrap_or(StemBundleEntry {
                        source_path: source_path.to_string(),
                        stems_file_path: Some(stems_file),
                        status: StemStatus::Extracting,
                        available_tracks: Vec::new(),
                        acapella_path: None,
                        instrumental_path: None,
                        error: None,
                    });
            }
            inner.inflight.insert(source_path.to_string());
        }

        let res = self.extract_stems_inner(source_path, &stems_file);
        {
            let mut inner = self.inner.lock().unwrap();
            inner.inflight.remove(source_path);
            inner.entries.insert(source_path.to_string(), res.clone());
        }
        self.emit();
        res
    }

    pub fn prepare_stems_background(&self, source_paths: Vec<String>) {
        for src in source_paths {
            if src.is_empty() {
                continue;
            }
            let mgr = self.clone();
            thread::spawn(move || {
                let _ = mgr.prepare_stems_sync(&src, None);
            });
        }
    }

    fn extract_stems_inner(&self, source_path: &str, stems_file: &str) -> StemBundleEntry {
        let Some((aca_path, inst_path, both_exist)) = self.output_paths(stems_file) else {
            return StemBundleEntry {
                source_path: source_path.to_string(),
                stems_file_path: Some(stems_file.to_string()),
                status: StemStatus::Error,
                available_tracks: Vec::new(),
                acapella_path: None,
                instrumental_path: None,
                error: Some("Could not read .vdjstems file".to_string()),
            };
        };

        let streams = probe_vdj_stems_streams(self.ffprobe_path.as_deref(), stems_file);
        let track_names: Vec<String> = streams.iter().map(|s| s.title.clone()).collect();

        if both_exist {
            return StemBundleEntry {
                source_path: source_path.to_string(),
                stems_file_path: Some(stems_file.to_string()),
                status: StemStatus::Ready,
                available_tracks: track_names,
                acapella_path: Some(aca_path.to_string_lossy().to_string()),
                instrumental_path: Some(inst_path.to_string_lossy().to_string()),
                error: None,
            };
        }

        let Some(ref ffmpeg_bin) = self.ffmpeg_path else {
            return StemBundleEntry {
                source_path: source_path.to_string(),
                stems_file_path: Some(stems_file.to_string()),
                status: StemStatus::Error,
                available_tracks: track_names,
                acapella_path: None,
                instrumental_path: None,
                error: Some("FFmpeg is required to extract VirtualDJ .vdjstems".to_string()),
            };
        };

        {
            let extracting = StemBundleEntry {
                source_path: source_path.to_string(),
                stems_file_path: Some(stems_file.to_string()),
                status: StemStatus::Extracting,
                available_tracks: track_names.clone(),
                acapella_path: None,
                instrumental_path: None,
                error: None,
            };
            self.inner
                .lock()
                .unwrap()
                .entries
                .insert(source_path.to_string(), extracting);
            self.emit();
        }

        let vocal = streams
            .iter()
            .find(|s| s.title.contains("vocal") || s.title.contains("vox"))
            .unwrap_or(&streams[0]);
        let inst_streams: Vec<&ProbedAudioStream> = streams
            .iter()
            .filter(|s| s.audio_index != vocal.audio_index)
            .collect();

        let tmp_aca = PathBuf::from(format!("{}.tmp.m4a", aca_path.to_string_lossy()));
        let tmp_inst = PathBuf::from(format!("{}.tmp.m4a", inst_path.to_string_lossy()));

        let aca_args = vec![
            "-y".into(),
            "-hide_banner".into(),
            "-i".into(),
            stems_file.into(),
            "-map".into(),
            format!("0:a:{}", vocal.audio_index),
            "-c:a".into(),
            "copy".into(),
            "-movflags".into(),
            "+faststart".into(),
            tmp_aca.to_string_lossy().to_string(),
        ];

        let run_res = self.run_ffmpeg_cmd(ffmpeg_bin, &aca_args).and_then(|_| {
            if inst_streams.len() == 1 {
                let args = vec![
                    "-y".into(),
                    "-hide_banner".into(),
                    "-i".into(),
                    stems_file.into(),
                    "-map".into(),
                    format!("0:a:{}", inst_streams[0].audio_index),
                    "-c:a".into(),
                    "copy".into(),
                    "-movflags".into(),
                    "+faststart".into(),
                    tmp_inst.to_string_lossy().to_string(),
                ];
                self.run_ffmpeg_cmd(ffmpeg_bin, &args)
            } else {
                let inputs: String = inst_streams
                    .iter()
                    .map(|s| format!("[0:a:{}]", s.audio_index))
                    .collect();
                let filter = format!(
                    "{inputs}amix=inputs={}:duration=longest:dropout_transition=0:normalize=0[inst]",
                    inst_streams.len()
                );
                let args = vec![
                    "-y".into(),
                    "-hide_banner".into(),
                    "-i".into(),
                    stems_file.into(),
                    "-filter_complex".into(),
                    filter,
                    "-map".into(),
                    "[inst]".into(),
                    "-c:a".into(),
                    "aac".into(),
                    "-b:a".into(),
                    "192k".into(),
                    "-movflags".into(),
                    "+faststart".into(),
                    tmp_inst.to_string_lossy().to_string(),
                ];
                self.run_ffmpeg_cmd(ffmpeg_bin, &args)
            }
        });

        match run_res
            .and_then(|_| fs::rename(&tmp_aca, &aca_path).map_err(|e| e.to_string()))
            .and_then(|_| fs::rename(&tmp_inst, &inst_path).map_err(|e| e.to_string()))
        {
            Ok(()) => {
                let _ = prune_stems_cache_dir(
                    &self.cache_dir,
                    STEMS_CACHE_MAX_BYTES,
                    &[aca_path.as_path(), inst_path.as_path()],
                );
                StemBundleEntry {
                    source_path: source_path.to_string(),
                    stems_file_path: Some(stems_file.to_string()),
                    status: StemStatus::Ready,
                    available_tracks: track_names,
                    acapella_path: Some(aca_path.to_string_lossy().to_string()),
                    instrumental_path: Some(inst_path.to_string_lossy().to_string()),
                    error: None,
                }
            }
            Err(err) => {
                let _ = fs::remove_file(&tmp_aca);
                let _ = fs::remove_file(&tmp_inst);
                StemBundleEntry {
                    source_path: source_path.to_string(),
                    stems_file_path: Some(stems_file.to_string()),
                    status: StemStatus::Error,
                    available_tracks: track_names,
                    acapella_path: None,
                    instrumental_path: None,
                    error: Some(err),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn parses_stem_bundle_group_keys() {
        assert_eq!(
            stem_bundle_group_key("stems_abc123_acapella.m4a"),
            Some("stems_abc123")
        );
        assert_eq!(
            stem_bundle_group_key("stems_abc123_instrumental.m4a"),
            Some("stems_abc123")
        );
        assert_eq!(stem_bundle_group_key("stems_abc123_acapella.m4a.tmp.m4a"), None);
        assert_eq!(stem_bundle_group_key("other.m4a"), None);
    }

    #[test]
    fn prunes_oldest_stem_pair_together_and_preserves_protected() {
        let dir = std::env::temp_dir().join(format!(
            "remix-soup-stems-cache-test-{}-{}",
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

        let prot_a = make_file("stems_prot_acapella.m4a", 40, 100);
        let prot_i = make_file("stems_prot_instrumental.m4a", 40, 100);
        let old_a = make_file("stems_old_acapella.m4a", 40, 200);
        let old_i = make_file("stems_old_instrumental.m4a", 40, 205);
        let new_a = make_file("stems_new_acapella.m4a", 40, 300);
        let new_i = make_file("stems_new_instrumental.m4a", 40, 305);

        let removed = prune_stems_cache_dir(
            &dir,
            160,
            &[prot_a.as_path(), prot_i.as_path()],
        );
        assert_eq!(removed, 2);
        assert!(prot_a.exists() && prot_i.exists());
        assert!(!old_a.exists() && !old_i.exists());
        assert!(new_a.exists() && new_i.exists());

        let _ = fs::remove_dir_all(&dir);
    }
}
