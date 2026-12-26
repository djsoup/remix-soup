use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use crate::paths::{app_data_dir, configure_hidden_command, find_ffmpeg_tool, normalize_path_str};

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

fn run_ffmpeg_cmd(ffmpeg_bin: &str, args: &[String]) -> Result<(), String> {
    let mut cmd = Command::new(ffmpeg_bin);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    configure_hidden_command(&mut cmd);
    let out = cmd.output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let tail: String = stderr
            .chars()
            .rev()
            .take(400)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        Err(if tail.trim().is_empty() {
            format!("FFmpeg exited with code {:?}", out.status.code())
        } else {
            tail
        })
    }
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
}

impl VdjStemsManager {
    pub fn new() -> Self {
        let cache_dir = app_data_dir().join("stems-cache");
        let _ = fs::create_dir_all(&cache_dir);
        Self {
            ffmpeg_path: find_ffmpeg_tool("ffmpeg"),
            ffprobe_path: find_ffmpeg_tool("ffprobe"),
            cache_dir,
            inner: Arc::new(Mutex::new(StemsInner {
                entries: HashMap::new(),
                inflight: HashSet::new(),
                app_handle: None,
            })),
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

        let run_res = run_ffmpeg_cmd(ffmpeg_bin, &aca_args).and_then(|_| {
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
                run_ffmpeg_cmd(ffmpeg_bin, &args)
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
                run_ffmpeg_cmd(ffmpeg_bin, &args)
            }
        });

        match run_res
            .and_then(|_| fs::rename(&tmp_aca, &aca_path).map_err(|e| e.to_string()))
            .and_then(|_| fs::rename(&tmp_inst, &inst_path).map_err(|e| e.to_string()))
        {
            Ok(()) => StemBundleEntry {
                source_path: source_path.to_string(),
                stems_file_path: Some(stems_file.to_string()),
                status: StemStatus::Ready,
                available_tracks: track_names,
                acapella_path: Some(aca_path.to_string_lossy().to_string()),
                instrumental_path: Some(inst_path.to_string_lossy().to_string()),
                error: None,
            },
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
