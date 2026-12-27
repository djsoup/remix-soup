use std::fs::{self, File};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use regex::Regex;
use reqwest::header::USER_AGENT;
use reqwest::multipart::{Form, Part};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};
use url::Url;

use crate::lyrics_online::{fetch_best_online_match, SearchOnlineLyricsArgs};
use crate::paths::{app_data_dir, configure_hidden_command, find_ffmpeg_tool};
use crate::vdj_lyrics::{
    is_virtual_dj_running, sync_all_pending_lyric_drafts, sync_lyrics_to_vdj_extra_db,
    SyncLyricsArgs,
};
use crate::vdj_stems::{find_vdj_stems_file, probe_vdj_stems_streams};

const WHISPER_TAG: &str = "b5907";
const WHISPER_WIN_CPU_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip";
const WHISPER_WIN_CUDA_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-win-cuda-12.4.0-x64.zip";
const HF_MODEL_BASE: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main";
const APP_USER_AGENT: &str = "Remix-Soup/1.0 (https://github.com/djsoup/remix-soup)";

struct ModelSpec {
    id: &'static str,
    label: &'static str,
    file_name: &'static str,
    approx_bytes: u64,
    description: &'static str,
    sha256: Option<&'static str>,
}

const MODEL_SPECS: &[ModelSpec] = &[
    ModelSpec {
        id: "base-q5_1",
        label: "Fast (base Q5_1)",
        file_name: "ggml-base-q5_1.bin",
        approx_bytes: 59_700_000,
        description: "Lightweight (~60 MB). Fast drafts on any CPU.",
        sha256: Some("422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898"),
    },
    ModelSpec {
        id: "small-q5_1",
        label: "Balanced (small Q5_1)",
        file_name: "ggml-small-q5_1.bin",
        approx_bytes: 190_000_000,
        description: "Recommended (~190 MB). Strong accuracy and speed on CPU or GPU.",
        sha256: Some("ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb"),
    },
    ModelSpec {
        id: "large-v3-turbo-q5_0",
        label: "Best (large-v3-turbo Q5_0)",
        file_name: "ggml-large-v3-turbo-q5_0.bin",
        approx_bytes: 574_000_000,
        description: "Best singing & multilingual accuracy (~574 MB). Fast on NVIDIA CUDA.",
        sha256: Some("394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2"),
    },
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiModelStatus {
    pub id: String,
    pub label: String,
    pub file_name: String,
    pub approx_bytes: u64,
    pub description: String,
    pub installed: bool,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiLyricsStatus {
    pub ffmpeg_available: bool,
    pub nvidia_gpu: Option<String>,
    pub whisper_tag: String,
    pub engine_cpu_installed: bool,
    pub engine_cuda_installed: bool,
    pub engine_path_fallback: Option<String>,
    pub install_dir: String,
    pub platform_supports_auto_download: bool,
    pub models: Vec<AiModelStatus>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiDownloadProgressEvent {
    kind: String,
    id: String,
    stage: String,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    percent: u32,
    message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiTranscribeProgressEvent {
    percent: u32,
    stage: String,
    message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscribeTrackArgs {
    pub file_path: String,
    pub provider: String, // "local" | "cloud"
    pub model_id: Option<String>,
    pub use_gpu: Option<bool>,
    pub language: Option<String>,
    pub prefer_vocal_stem: Option<bool>,
    pub explicit_stems_path: Option<String>,
    pub prompt_hint: Option<String>,
    pub cloud_endpoint: Option<String>,
    pub cloud_model: Option<String>,
    pub cloud_api_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTranscribeResult {
    pub vdj_words_text: String,
    pub word_count: usize,
    pub used_vocal_stem: bool,
    pub engine_used: String,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchSongInput {
    pub file_path: String,
    pub file_name: String,
    pub author: Option<String>,
    pub title: Option<String>,
    pub duration: Option<f64>,
    pub audio_sig: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchPopulateLyricsArgs {
    pub songs: Vec<BatchSongInput>,
    pub mode: String, // "online-only" | "online-then-ai" | "ai-only"
    pub provider: Option<String>,
    pub model_id: Option<String>,
    pub use_gpu: Option<bool>,
    pub language: Option<String>,
    pub prefer_vocal_stem: Option<bool>,
    pub cloud_endpoint: Option<String>,
    pub cloud_model: Option<String>,
    pub cloud_api_key: Option<String>,
    pub auto_sync_after: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchLyricsProgressEvent {
    pub index: usize,
    pub total: usize,
    pub file_path: String,
    pub display_title: String,
    pub stage: String,
    pub succeeded: usize,
    pub skipped: usize,
    pub failed: usize,
    pub last_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchPopulateLyricsResult {
    pub canceled: bool,
    pub processed: usize,
    pub succeeded: usize,
    pub skipped: usize,
    pub failed: usize,
    pub synced_to_vdj: usize,
    pub message: String,
}

struct PreparedAudio {
    path: PathBuf,
    used_vocal_stem: bool,
}

impl Drop for PreparedAudio {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

#[derive(Clone)]
pub struct AiLyricsManager {
    cancel_flag: Arc<AtomicBool>,
    batch_cancel_flag: Arc<AtomicBool>,
    active_pid: Arc<Mutex<Option<u32>>>,
    busy: Arc<AtomicBool>,
}

impl AiLyricsManager {
    pub fn new() -> Self {
        Self {
            cancel_flag: Arc::new(AtomicBool::new(false)),
            batch_cancel_flag: Arc::new(AtomicBool::new(false)),
            active_pid: Arc::new(Mutex::new(None)),
            busy: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn cancel_active(&self) {
        self.cancel_flag.store(true, Ordering::SeqCst);
        self.kill_active_child();
    }

    pub fn cancel_batch(&self) {
        self.batch_cancel_flag.store(true, Ordering::SeqCst);
        self.cancel_flag.store(true, Ordering::SeqCst);
        self.kill_active_child();
    }

    fn kill_active_child(&self) {
        let pid_opt = self.active_pid.lock().ok().and_then(|mut g| g.take());
        let Some(pid) = pid_opt else {
            return;
        };
        #[cfg(target_os = "windows")]
        {
            let mut cmd = Command::new("taskkill");
            cmd.args(["/PID", &pid.to_string(), "/T", "/F"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            configure_hidden_command(&mut cmd);
            let _ = cmd.output();
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = Command::new("kill")
                .args(["-9", &pid.to_string()])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .output();
        }
    }

    fn set_pid(&self, pid: Option<u32>) {
        if let Ok(mut g) = self.active_pid.lock() {
            *g = pid;
        }
    }

    pub fn get_status(&self) -> AiLyricsStatus {
        let root = whisper_root_dir();
        let cpu_exe = find_whisper_cli_in_dir(&root.join("bin-cpu"));
        let cuda_exe = find_whisper_cli_in_dir(&root.join("bin-cuda"));
        let path_fallback = find_whisper_on_path();
        let models = MODEL_SPECS
            .iter()
            .map(|spec| {
                let p = root.join("models").join(spec.file_name);
                let size_bytes = fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
                AiModelStatus {
                    id: spec.id.to_string(),
                    label: spec.label.to_string(),
                    file_name: spec.file_name.to_string(),
                    approx_bytes: spec.approx_bytes,
                    description: spec.description.to_string(),
                    installed: size_bytes > 10_000_000,
                    size_bytes,
                }
            })
            .collect();

        AiLyricsStatus {
            ffmpeg_available: find_ffmpeg_tool("ffmpeg").is_some(),
            nvidia_gpu: detect_nvidia_gpu(),
            whisper_tag: WHISPER_TAG.to_string(),
            engine_cpu_installed: cpu_exe.is_some(),
            engine_cuda_installed: cuda_exe.is_some(),
            engine_path_fallback: path_fallback.map(|p| p.to_string_lossy().to_string()),
            install_dir: root.to_string_lossy().to_string(),
            platform_supports_auto_download: cfg!(target_os = "windows"),
            models,
        }
    }

    pub async fn download_engine(&self, app: &AppHandle, variant: &str) -> Result<AiLyricsStatus, String> {
        let clean = variant.trim().to_lowercase();
        if clean != "cpu" && clean != "cuda" {
            return Err("Engine variant must be 'cpu' or 'cuda'.".to_string());
        }
        if !cfg!(target_os = "windows") {
            return Err("Automatic whisper.cpp binary download currently targets Windows x64. Install whisper-cli on PATH on this OS.".to_string());
        }
        if self.busy.swap(true, Ordering::SeqCst) {
            return Err("Another AI download or transcription task is already running.".to_string());
        }
        self.cancel_flag.store(false, Ordering::SeqCst);

        let result = self.download_engine_inner(app, &clean).await;
        self.busy.store(false, Ordering::SeqCst);
        result?;
        Ok(self.get_status())
    }

    async fn download_engine_inner(&self, app: &AppHandle, variant: &str) -> Result<(), String> {
        let url = if variant == "cuda" {
            WHISPER_WIN_CUDA_URL
        } else {
            WHISPER_WIN_CPU_URL
        };
        let root = whisper_root_dir();
        fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        let zip_part = root.join(format!("whisper-{variant}.zip.part"));
        let _zip_guard = TempFileGuard(zip_part.clone());

        self.stream_download_to_file(app, "engine", variant, url, &zip_part, None)
            .await?;

        if self.cancel_flag.load(Ordering::SeqCst) {
            return Err("Download canceled.".to_string());
        }

        let _ = app.emit(
            "ai-lyrics:download-progress",
            AiDownloadProgressEvent {
                kind: "engine".to_string(),
                id: variant.to_string(),
                stage: "extracting".to_string(),
                downloaded_bytes: 0,
                total_bytes: None,
                percent: 96,
                message: format!("Extracting whisper.cpp ({})…", variant.to_uppercase()),
            },
        );

        let target_dir = root.join(format!("bin-{variant}"));
        let tmp_dir = root.join(format!("bin-{variant}.tmp"));
        let zip_copy = zip_part.clone();
        let tmp_copy = tmp_dir.clone();
        let target_copy = target_dir.clone();

        tokio::task::spawn_blocking(move || -> Result<(), String> {
            if tmp_copy.exists() {
                let _ = fs::remove_dir_all(&tmp_copy);
            }
            fs::create_dir_all(&tmp_copy).map_err(|e| e.to_string())?;
            let zip_file = File::open(&zip_copy).map_err(|e| e.to_string())?;
            let mut archive = zip::ZipArchive::new(zip_file)
                .map_err(|e| format!("Failed to open downloaded zip: {e}"))?;

            for i in 0..archive.len() {
                let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
                let Some(rel_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
                    continue;
                };
                let out_path = tmp_copy.join(rel_path);
                if entry.is_dir() {
                    fs::create_dir_all(&out_path).map_err(|e| e.to_string())?;
                } else {
                    if let Some(parent) = out_path.parent() {
                        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                    }
                    let mut out_file = File::create(&out_path).map_err(|e| e.to_string())?;
                    std::io::copy(&mut entry, &mut out_file).map_err(|e| e.to_string())?;
                }
            }

            if find_whisper_cli_in_dir(&tmp_copy).is_none() {
                let _ = fs::remove_dir_all(&tmp_copy);
                return Err("whisper-cli executable was not found inside the downloaded archive.".to_string());
            }

            if target_copy.exists() {
                let _ = fs::remove_dir_all(&target_copy);
            }
            fs::rename(&tmp_copy, &target_copy).map_err(|e| e.to_string())?;
            Ok(())
        })
        .await
        .map_err(|e| e.to_string())??;

        let _ = app.emit(
            "ai-lyrics:download-progress",
            AiDownloadProgressEvent {
                kind: "engine".to_string(),
                id: variant.to_string(),
                stage: "ready".to_string(),
                downloaded_bytes: 0,
                total_bytes: None,
                percent: 100,
                message: format!("whisper.cpp ({}) ready.", variant.to_uppercase()),
            },
        );
        Ok(())
    }

    pub async fn download_model(&self, app: &AppHandle, model_id: &str) -> Result<AiLyricsStatus, String> {
        let Some(spec) = MODEL_SPECS.iter().find(|s| s.id == model_id) else {
            return Err(format!("Unknown Whisper model id '{model_id}'."));
        };
        if self.busy.swap(true, Ordering::SeqCst) {
            return Err("Another AI download or transcription task is already running.".to_string());
        }
        self.cancel_flag.store(false, Ordering::SeqCst);

        let models_dir = whisper_root_dir().join("models");
        let res: Result<(), String> = async {
            fs::create_dir_all(&models_dir).map_err(|e| e.to_string())?;
            let final_path = models_dir.join(spec.file_name);
            let part_path = models_dir.join(format!("{}.part", spec.file_name));
            let _part_guard = TempFileGuard(part_path.clone());
            let url = format!("{HF_MODEL_BASE}/{}", spec.file_name);

            self.stream_download_to_file(app, "model", spec.id, &url, &part_path, spec.sha256)
                .await?;

            if self.cancel_flag.load(Ordering::SeqCst) {
                return Err("Download canceled.".to_string());
            }
            let size = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
            if size < 10_000_000 {
                return Err("Downloaded model file looks incomplete (< 10 MB).".to_string());
            }
            if final_path.exists() {
                let _ = fs::remove_file(&final_path);
            }
            fs::rename(&part_path, &final_path).map_err(|e| e.to_string())?;

            let _ = app.emit(
                "ai-lyrics:download-progress",
                AiDownloadProgressEvent {
                    kind: "model".to_string(),
                    id: spec.id.to_string(),
                    stage: "ready".to_string(),
                    downloaded_bytes: size,
                    total_bytes: Some(size),
                    percent: 100,
                    message: format!("Model {} ready.", spec.label),
                },
            );
            Ok(())
        }
        .await;

        self.busy.store(false, Ordering::SeqCst);
        res?;
        Ok(self.get_status())
    }

    async fn stream_download_to_file(
        &self,
        app: &AppHandle,
        kind: &str,
        id: &str,
        url: &str,
        dest: &Path,
        expected_sha256: Option<&str>,
    ) -> Result<(), String> {
        let client = reqwest::Client::builder()
            .https_only(true)
            .timeout(Duration::from_secs(1800))
            .build()
            .map_err(|e| e.to_string())?;

        let mut resp = client
            .get(url)
            .header(USER_AGENT, APP_USER_AGENT)
            .send()
            .await
            .map_err(|e| format!("Download failed: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("Download returned HTTP {}", resp.status()));
        }

        let total = resp.content_length();
        let mut out = File::create(dest).map_err(|e| e.to_string())?;
        let mut hasher = Sha256::new();
        let mut downloaded: u64 = 0;
        let mut last_emit_bytes: u64 = 0;

        while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
            if self.cancel_flag.load(Ordering::SeqCst) {
                return Err("Download canceled.".to_string());
            }
            out.write_all(&chunk).map_err(|e| e.to_string())?;
            hasher.update(&chunk);
            downloaded += chunk.len() as u64;
            if downloaded - last_emit_bytes >= 512 * 1024 || total == Some(downloaded) {
                last_emit_bytes = downloaded;
                let percent = total
                    .filter(|&t| t > 0)
                    .map(|t| ((downloaded as f64 / t as f64) * 95.0).round() as u32)
                    .unwrap_or(10)
                    .min(95);
                let _ = app.emit(
                    "ai-lyrics:download-progress",
                    AiDownloadProgressEvent {
                        kind: kind.to_string(),
                        id: id.to_string(),
                        stage: "downloading".to_string(),
                        downloaded_bytes: downloaded,
                        total_bytes: total,
                        percent,
                        message: format!(
                            "Downloading {id}… {:.1} MB{}",
                            downloaded as f64 / (1024.0 * 1024.0),
                            total
                                .map(|t| format!(" / {:.1} MB", t as f64 / (1024.0 * 1024.0)))
                                .unwrap_or_default()
                        ),
                    },
                );
            }
        }
        out.flush().map_err(|e| e.to_string())?;
        if let Some(expected_total) = total {
            if downloaded != expected_total {
                return Err(format!(
                    "Incomplete download: received {downloaded} of {expected_total} bytes."
                ));
            }
        }
        let actual_hex = hex::encode(hasher.finalize());
        verify_sha256_hex(&actual_hex, expected_sha256)?;
        Ok(())
    }

    pub async fn transcribe_track(
        &self,
        app: &AppHandle,
        args: TranscribeTrackArgs,
    ) -> Result<AiTranscribeResult, String> {
        if self.busy.swap(true, Ordering::SeqCst) {
            return Err("Another AI download or transcription task is already running.".to_string());
        }
        self.cancel_flag.store(false, Ordering::SeqCst);
        let res = self.transcribe_track_inner(app, &args).await;
        self.busy.store(false, Ordering::SeqCst);
        res
    }

    async fn transcribe_track_inner(
        &self,
        app: &AppHandle,
        args: &TranscribeTrackArgs,
    ) -> Result<AiTranscribeResult, String> {
        let file_path = args.file_path.trim();
        if file_path.is_empty() || !Path::new(file_path).is_file() {
            return Err("Track file not found on disk.".to_string());
        }
        let provider = args.provider.trim().to_lowercase();
        let prefer_vocal_stem = args.prefer_vocal_stem.unwrap_or(true);
        let is_cloud = provider == "cloud";

        let _ = app.emit(
            "ai-lyrics:progress",
            AiTranscribeProgressEvent {
                percent: 5,
                stage: "preparing".to_string(),
                message: if prefer_vocal_stem {
                    "Extracting vocal stem audio…".to_string()
                } else {
                    "Preparing audio for transcription…".to_string()
                },
            },
        );

        let src_owned = file_path.to_string();
        let stems_owned = args.explicit_stems_path.clone();
        let prepared = tokio::task::spawn_blocking(move || {
            prepare_audio_for_transcription(
                &src_owned,
                stems_owned.as_deref(),
                prefer_vocal_stem,
                is_cloud,
            )
        })
        .await
        .map_err(|e| e.to_string())??;

        if self.cancel_flag.load(Ordering::SeqCst) {
            return Err("Transcription canceled.".to_string());
        }

        if is_cloud {
            let _ = app.emit(
                "ai-lyrics:progress",
                AiTranscribeProgressEvent {
                    percent: 35,
                    stage: "transcribing".to_string(),
                    message: "Uploading vocal audio to Cloud Whisper…".to_string(),
                },
            );
            let (vdj_words_text, word_count) =
                self.transcribe_with_cloud(&prepared.path, args).await?;
            let _ = app.emit(
                "ai-lyrics:progress",
                AiTranscribeProgressEvent {
                    percent: 100,
                    stage: "done".to_string(),
                    message: format!("Transcribed {word_count} words via Cloud Whisper."),
                },
            );
            let stem_note = if prepared.used_vocal_stem {
                "from VirtualDJ vocal stem"
            } else {
                "from full mix (no .vdjstems found)"
            };
            return Ok(AiTranscribeResult {
                vdj_words_text,
                word_count,
                used_vocal_stem: prepared.used_vocal_stem,
                engine_used: "cloud".to_string(),
                message: format!("Transcribed {word_count} words {stem_note} via Cloud Whisper."),
            });
        }

        // Local whisper.cpp mode
        let model_id = args.model_id.as_deref().unwrap_or("small-q5_1");
        let model_spec = MODEL_SPECS
            .iter()
            .find(|s| s.id == model_id)
            .ok_or_else(|| format!("Unknown model '{model_id}'."))?;
        let model_path = whisper_root_dir().join("models").join(model_spec.file_name);
        if !model_path.is_file() {
            return Err(format!(
                "Whisper model '{}' is not downloaded yet. Click Download in AI Settings first.",
                model_spec.label
            ));
        }

        let root = whisper_root_dir();
        let cuda_exe = find_whisper_cli_in_dir(&root.join("bin-cuda"));
        let cpu_exe = find_whisper_cli_in_dir(&root.join("bin-cpu"));
        let path_exe = find_whisper_on_path();
        let use_gpu = args.use_gpu.unwrap_or(true);

        let (primary_exe, primary_label, force_no_gpu) = if use_gpu && cuda_exe.is_some() {
            (cuda_exe.clone().unwrap(), "local-cuda", false)
        } else if let Some(exe) = cpu_exe.clone() {
            (exe, "local-cpu", false)
        } else if let Some(exe) = cuda_exe.clone() {
            (exe, "local-cpu", true)
        } else if let Some(exe) = path_exe {
            (exe, "local-path", !use_gpu)
        } else {
            return Err(
                "whisper.cpp engine is not installed yet. Click Download CPU or CUDA Engine in AI Settings."
                    .to_string(),
            );
        };

        let mgr = self.clone();
        let app_clone = app.clone();
        let wav_path = prepared.path.clone();
        let language = args.language.clone();
        let prompt_hint = args.prompt_hint.clone();
        let cpu_fallback_exe = cpu_exe;
        let used_vocal_stem = prepared.used_vocal_stem;

        let (vdj_words_text, word_count, engine_used, fallback_note) =
            tokio::task::spawn_blocking(move || -> Result<(String, usize, String, bool), String> {
                match mgr.run_whisper_cli(
                    &app_clone,
                    &primary_exe,
                    &model_path,
                    &wav_path,
                    language.as_deref(),
                    prompt_hint.as_deref(),
                    force_no_gpu,
                ) {
                    Ok((txt, cnt)) => Ok((txt, cnt, primary_label.to_string(), false)),
                    Err(err) => {
                        if mgr.cancel_flag.load(Ordering::SeqCst) {
                            return Err("Transcription canceled.".to_string());
                        }
                        if primary_label == "local-cuda" {
                            let fb_exe = cpu_fallback_exe.unwrap_or_else(|| primary_exe.clone());
                            let _ = app_clone.emit(
                                "ai-lyrics:progress",
                                AiTranscribeProgressEvent {
                                    percent: 10,
                                    stage: "transcribing".to_string(),
                                    message: "CUDA failed — retrying on CPU…".to_string(),
                                },
                            );
                            let (txt, cnt) = mgr.run_whisper_cli(
                                &app_clone,
                                &fb_exe,
                                &model_path,
                                &wav_path,
                                language.as_deref(),
                                prompt_hint.as_deref(),
                                true,
                            )?;
                            Ok((txt, cnt, "local-cpu".to_string(), true))
                        } else {
                            Err(err)
                        }
                    }
                }
            })
            .await
            .map_err(|e| e.to_string())??;

        let stem_note = if used_vocal_stem {
            "from VirtualDJ vocal stem"
        } else {
            "from full mix (no .vdjstems found)"
        };
        let fb_str = if fallback_note { " (fell back to CPU)" } else { "" };
        Ok(AiTranscribeResult {
            vdj_words_text,
            word_count,
            used_vocal_stem,
            engine_used: engine_used.clone(),
            message: format!("Transcribed {word_count} words {stem_note} via {engine_used}{fb_str}."),
        })
    }

    #[allow(clippy::too_many_arguments)]
    fn run_whisper_cli(
        &self,
        app: &AppHandle,
        exe_path: &Path,
        model_path: &Path,
        wav_path: &Path,
        language: Option<&str>,
        prompt_hint: Option<&str>,
        no_gpu: bool,
    ) -> Result<(String, usize), String> {
        let exe_dir = exe_path
            .parent()
            .ok_or_else(|| "Invalid whisper-cli path.".to_string())?;
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let out_prefix = std::env::temp_dir().join(format!("remix_soup_whisper_{stamp}"));
        let json_out = PathBuf::from(format!("{}.json", out_prefix.to_string_lossy()));
        let _json_guard = TempFileGuard(json_out.clone());

        let mut cmd = Command::new(exe_path);
        // Set working directory to exe_dir so Windows resolves sibling whisper/ggml/CUDA DLLs
        cmd.current_dir(exe_dir)
            .arg("-m")
            .arg(model_path)
            .arg("-f")
            .arg(wav_path)
            // NOTE: Intentionally never pass --vad with -ojf (whisper.cpp bug #4046 drifts token offsets)
            .arg("-ojf")
            .arg("-of")
            .arg(&out_prefix)
            .arg("-pp")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());

        if let Some(lang) = language.map(str::trim).filter(|s| !s.is_empty() && *s != "auto") {
            cmd.args(["-l", lang]);
        }
        if let Some(hint) = prompt_hint.map(str::trim).filter(|s| !s.is_empty()) {
            let truncated: String = hint.chars().take(400).collect();
            cmd.args(["--prompt", &truncated]);
        }
        if no_gpu {
            cmd.arg("-ng");
        }
        configure_hidden_command(&mut cmd);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start whisper-cli ({}): {e}", exe_path.display()))?;
        self.set_pid(Some(child.id()));

        static PROGRESS_RE: OnceLock<Regex> = OnceLock::new();
        let prog_re = PROGRESS_RE.get_or_init(|| Regex::new(r"progress\s*=\s*(\d{1,3})%").unwrap());
        let mut stderr_tail = String::new();

        if let Some(stderr) = child.stderr.take() {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                if self.cancel_flag.load(Ordering::SeqCst) {
                    self.kill_active_child();
                    let _ = child.wait();
                    self.set_pid(None);
                    return Err("Transcription canceled.".to_string());
                }
                if let Some(caps) = prog_re.captures(&line) {
                    if let Ok(pct) = caps[1].parse::<u32>() {
                        let _ = app.emit(
                            "ai-lyrics:progress",
                            AiTranscribeProgressEvent {
                                percent: pct.min(99),
                                stage: "transcribing".to_string(),
                                message: format!("Transcribing vocals… {pct}%"),
                            },
                        );
                    }
                }
                if stderr_tail.len() > 2000 {
                    let mut cut = 1000.min(stderr_tail.len());
                    while cut < stderr_tail.len() && !stderr_tail.is_char_boundary(cut) {
                        cut += 1;
                    }
                    stderr_tail.drain(..cut);
                }
                stderr_tail.push_str(&line);
                stderr_tail.push('\n');
            }
        }

        let status = child.wait().map_err(|e| e.to_string())?;
        self.set_pid(None);

        if self.cancel_flag.load(Ordering::SeqCst) {
            return Err("Transcription canceled.".to_string());
        }
        if !status.success() {
            let msg: String = stderr_tail
                .chars()
                .rev()
                .take(400)
                .collect::<String>()
                .chars()
                .rev()
                .collect();
            return Err(format!("whisper-cli exited with {:?}: {}", status.code(), msg.trim()));
        }

        let json_str = fs::read_to_string(&json_out)
            .map_err(|e| format!("whisper-cli did not write JSON output: {e}"))?;
        parse_whisper_cpp_json_to_vdj_words(&json_str)
    }

    async fn transcribe_with_cloud(
        &self,
        audio_path: &Path,
        args: &TranscribeTrackArgs,
    ) -> Result<(String, usize), String> {
        let api_key = args
            .cloud_api_key
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_string();
        if api_key.is_empty() {
            return Err("Enter your Cloud Whisper API key (Groq or OpenAI-compatible) in AI Settings.".to_string());
        }
        let endpoint = args
            .cloud_endpoint
            .as_deref()
            .unwrap_or("https://api.groq.com/openai/v1/audio/transcriptions")
            .trim()
            .to_string();
        let parsed = Url::parse(&endpoint).map_err(|e| format!("Invalid cloud endpoint URL: {e}"))?;
        if parsed.scheme() != "https" {
            return Err("Cloud Whisper endpoint must use https://.".to_string());
        }
        let model = args
            .cloud_model
            .as_deref()
            .unwrap_or("whisper-large-v3-turbo")
            .trim()
            .to_string();

        let bytes = fs::read(audio_path).map_err(|e| e.to_string())?;
        let fname = audio_path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "vocals.mp3".to_string());
        let mime = if fname.to_lowercase().ends_with(".m4a") {
            "audio/mp4"
        } else {
            "audio/mpeg"
        };

        let file_part = Part::bytes(bytes)
            .file_name(fname)
            .mime_str(mime)
            .map_err(|e| e.to_string())?;

        let mut form = Form::new()
            .part("file", file_part)
            .text("model", model)
            .text("response_format", "verbose_json")
            .text("timestamp_granularities[]", "word")
            .text("timestamp_granularities[]", "segment");

        if let Some(lang) = args
            .language
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "auto")
        {
            form = form.text("language", lang.to_string());
        }
        if let Some(hint) = args
            .prompt_hint
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let truncated: String = hint.chars().take(400).collect();
            form = form.text("prompt", truncated);
        }

        let client = reqwest::Client::builder()
            .https_only(true)
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|e| e.to_string())?;
        let resp = client
            .post(&endpoint)
            .header(USER_AGENT, APP_USER_AGENT)
            .bearer_auth(api_key)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Cloud Whisper request failed: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            let tail: String = body.chars().take(300).collect();
            return Err(format!("Cloud Whisper returned HTTP {status}: {tail}"));
        }

        let body = resp.text().await.map_err(|e| e.to_string())?;
        parse_openai_verbose_json_to_vdj_words(&body)
    }

    pub async fn batch_populate_lyrics(
        &self,
        app: &AppHandle,
        args: BatchPopulateLyricsArgs,
    ) -> Result<BatchPopulateLyricsResult, String> {
        let total = args.songs.len();
        if total == 0 {
            return Ok(BatchPopulateLyricsResult {
                canceled: false,
                processed: 0,
                succeeded: 0,
                skipped: 0,
                failed: 0,
                synced_to_vdj: 0,
                message: "No songs selected for batch lyrics.".to_string(),
            });
        }

        self.batch_cancel_flag.store(false, Ordering::SeqCst);
        self.cancel_flag.store(false, Ordering::SeqCst);
        let mode = args.mode.trim().to_lowercase();
        let do_online = mode == "online-only" || mode == "online-then-ai";
        let do_ai = mode == "ai-only" || mode == "online-then-ai";

        let mut processed = 0usize;
        let mut succeeded = 0usize;
        let mut skipped = 0usize;
        let mut failed = 0usize;
        let mut canceled = false;

        for (idx, song) in args.songs.iter().enumerate() {
            if self.batch_cancel_flag.load(Ordering::SeqCst) {
                canceled = true;
                break;
            }
            let display_title = match (&song.author, &song.title) {
                (Some(a), Some(t)) if !a.is_empty() && !t.is_empty() => format!("{a} — {t}"),
                (_, Some(t)) if !t.is_empty() => t.clone(),
                _ => song.file_name.clone(),
            };

            let _ = app.emit(
                "lyrics-batch:progress",
                BatchLyricsProgressEvent {
                    index: idx + 1,
                    total,
                    file_path: song.file_path.clone(),
                    display_title: display_title.clone(),
                    stage: if do_online { "online".to_string() } else { "ai".to_string() },
                    succeeded,
                    skipped,
                    failed,
                    last_note: format!("Processing {display_title}…"),
                },
            );

            let mut vdj_words_opt: Option<String> = None;
            let mut prompt_hint: Option<String> = None;
            let mut note = String::new();

            if do_online {
                if idx > 0 {
                    tokio::time::sleep(Duration::from_millis(250)).await;
                }
                match fetch_best_online_match(SearchOnlineLyricsArgs {
                    artist: song.author.clone(),
                    title: song.title.clone(),
                    file_name: Some(song.file_name.clone()),
                    duration: song.duration,
                })
                .await
                {
                    Ok(Some(cand)) => {
                        if let Some(synced) = cand.synced_lyrics.as_deref() {
                            if let Some((converted, cnt)) = lrc_to_vdj_words_text(synced) {
                                vdj_words_opt = Some(converted);
                                note = format!("LRCLIB synced ({cnt} words)");
                            }
                        } else if let Some(plain) = cand.plain_lyrics.as_deref() {
                            prompt_hint = Some(plain.chars().take(400).collect());
                            note = "LRCLIB plain text found (using as AI hint)".to_string();
                        }
                    }
                    Ok(None) => {
                        note = "No online match".to_string();
                    }
                    Err(err) => {
                        note = format!("Online lookup error: {err}");
                    }
                }
            }

            if vdj_words_opt.is_none() && do_ai {
                if self.batch_cancel_flag.load(Ordering::SeqCst) {
                    canceled = true;
                    break;
                }
                let _ = app.emit(
                    "lyrics-batch:progress",
                    BatchLyricsProgressEvent {
                        index: idx + 1,
                        total,
                        file_path: song.file_path.clone(),
                        display_title: display_title.clone(),
                        stage: "ai".to_string(),
                        succeeded,
                        skipped,
                        failed,
                        last_note: format!("Transcribing {display_title}…"),
                    },
                );
                let res = self
                    .transcribe_track(
                        app,
                        TranscribeTrackArgs {
                            file_path: song.file_path.clone(),
                            provider: args.provider.clone().unwrap_or_else(|| "local".to_string()),
                            model_id: args.model_id.clone(),
                            use_gpu: args.use_gpu,
                            language: args.language.clone(),
                            prefer_vocal_stem: args.prefer_vocal_stem,
                            explicit_stems_path: None,
                            prompt_hint,
                            cloud_endpoint: args.cloud_endpoint.clone(),
                            cloud_model: args.cloud_model.clone(),
                            cloud_api_key: args.cloud_api_key.clone(),
                        },
                    )
                    .await;
                match res {
                    Ok(ai) => {
                        vdj_words_opt = Some(ai.vdj_words_text);
                        note = format!("AI ({}, {} words)", ai.engine_used, ai.word_count);
                    }
                    Err(err) => {
                        if self.batch_cancel_flag.load(Ordering::SeqCst) {
                            canceled = true;
                            break;
                        }
                        failed += 1;
                        processed += 1;
                        let _ = app.emit(
                            "lyrics-batch:progress",
                            BatchLyricsProgressEvent {
                                index: idx + 1,
                                total,
                                file_path: song.file_path.clone(),
                                display_title,
                                stage: "failed".to_string(),
                                succeeded,
                                skipped,
                                failed,
                                last_note: err,
                            },
                        );
                        continue;
                    }
                }
            }

            processed += 1;
            if let Some(words_text) = vdj_words_opt {
                let save_res = sync_lyrics_to_vdj_extra_db(SyncLyricsArgs {
                    file_path: Some(song.file_path.clone()),
                    edit_file_path: None,
                    audio_sig: song.audio_sig.clone(),
                    existing_db_path: None,
                    vdj_words_text: words_text,
                    draft_only: true,
                });
                if save_res.ok {
                    succeeded += 1;
                } else {
                    failed += 1;
                    note = save_res.message;
                }
            } else {
                skipped += 1;
            }

            let _ = app.emit(
                "lyrics-batch:progress",
                BatchLyricsProgressEvent {
                    index: idx + 1,
                    total,
                    file_path: song.file_path.clone(),
                    display_title,
                    stage: "saved".to_string(),
                    succeeded,
                    skipped,
                    failed,
                    last_note: note,
                },
            );
        }

        let mut synced_to_vdj = 0usize;
        let auto_sync = args.auto_sync_after.unwrap_or(true);
        if auto_sync && succeeded > 0 && !is_virtual_dj_running() {
            let sync_res = tokio::task::spawn_blocking(sync_all_pending_lyric_drafts)
                .await
                .ok();
            if let Some(sr) = sync_res {
                synced_to_vdj = sr.synced_count;
            }
        }

        let status_word = if canceled { "Batch canceled" } else { "Batch finished" };
        let sync_note = if synced_to_vdj > 0 {
            format!(" • synced {synced_to_vdj} directly to extra.db")
        } else if succeeded > 0 && is_virtual_dj_running() {
            " • saved as drafts (close VirtualDJ and click Sync All Drafts)".to_string()
        } else {
            String::new()
        };

        Ok(BatchPopulateLyricsResult {
            canceled,
            processed,
            succeeded,
            skipped,
            failed,
            synced_to_vdj,
            message: format!(
                "{status_word}: {succeeded} filled, {skipped} skipped, {failed} failed{sync_note}."
            ),
        })
    }
}

fn whisper_root_dir() -> PathBuf {
    app_data_dir().join("ai-whisper")
}

fn find_whisper_cli_in_dir(dir: &Path) -> Option<PathBuf> {
    if !dir.is_dir() {
        return None;
    }
    let exe_name = if cfg!(target_os = "windows") {
        "whisper-cli.exe"
    } else {
        "whisper-cli"
    };
    search_exe_recursive(dir, exe_name, 0, 3)
}

fn search_exe_recursive(dir: &Path, target: &str, depth: usize, max_depth: usize) -> Option<PathBuf> {
    if depth > max_depth {
        return None;
    }
    let entries = fs::read_dir(dir).ok()?;
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if name.eq_ignore_ascii_case(target) {
                    return Some(path);
                }
            }
        } else if path.is_dir() {
            subdirs.push(path);
        }
    }
    for sub in subdirs {
        if let Some(found) = search_exe_recursive(&sub, target, depth + 1, max_depth) {
            return Some(found);
        }
    }
    None
}

fn find_whisper_on_path() -> Option<PathBuf> {
    let candidates: &[&str] = if cfg!(target_os = "windows") {
        &["whisper-cli.exe", "whisper-cli"]
    } else {
        &["whisper-cli"]
    };
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in candidates {
            let p = dir.join(name);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

fn detect_nvidia_gpu() -> Option<String> {
    let mut cmd = Command::new("nvidia-smi");
    cmd.args(["--query-gpu=name", "--format=csv,noheader"])
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    configure_hidden_command(&mut cmd);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let first = String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(str::trim)
        .find(|s| !s.is_empty())?
        .to_string();
    Some(first)
}

fn prepare_audio_for_transcription(
    file_path: &str,
    explicit_stems_path: Option<&str>,
    prefer_vocal_stem: bool,
    for_cloud: bool,
) -> Result<PreparedAudio, String> {
    let Some(ffmpeg_bin) = find_ffmpeg_tool("ffmpeg") else {
        return Err("FFmpeg is required to extract vocal audio for AI transcription.".to_string());
    };
    let ffprobe_bin = find_ffmpeg_tool("ffprobe");

    let stems_opt = if prefer_vocal_stem {
        explicit_stems_path
            .map(|s| s.to_string())
            .filter(|s| Path::new(s).is_file())
            .or_else(|| find_vdj_stems_file(file_path))
    } else {
        None
    };

    let (input_path, map_audio_idx, used_vocal_stem) = if let Some(ref stems_file) = stems_opt {
        let streams = probe_vdj_stems_streams(ffprobe_bin.as_deref(), stems_file);
        let vocal_idx = streams
            .iter()
            .find(|s| s.title.contains("vocal"))
            .map(|s| s.audio_index)
            .unwrap_or(0);
        (stems_file.as_str(), Some(vocal_idx), true)
    } else {
        (file_path, None, false)
    };

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    if for_cloud {
        let mp3_out = std::env::temp_dir().join(format!("remix_soup_ai_{stamp}.mp3"));
        if run_ffmpeg_extract(&ffmpeg_bin, input_path, map_audio_idx, &mp3_out, "mp3").is_ok()
            && fs::metadata(&mp3_out).map(|m| m.len() > 512).unwrap_or(false)
        {
            return Ok(PreparedAudio {
                path: mp3_out,
                used_vocal_stem,
            });
        }
        let _ = fs::remove_file(&mp3_out);
        let m4a_out = std::env::temp_dir().join(format!("remix_soup_ai_{stamp}.m4a"));
        run_ffmpeg_extract(&ffmpeg_bin, input_path, map_audio_idx, &m4a_out, "m4a")?;
        return Ok(PreparedAudio {
            path: m4a_out,
            used_vocal_stem,
        });
    }

    let wav_out = std::env::temp_dir().join(format!("remix_soup_ai_{stamp}.wav"));
    run_ffmpeg_extract(&ffmpeg_bin, input_path, map_audio_idx, &wav_out, "wav")?;
    Ok(PreparedAudio {
        path: wav_out,
        used_vocal_stem,
    })
}

fn run_ffmpeg_extract(
    ffmpeg_bin: &str,
    input_path: &str,
    map_audio_idx: Option<usize>,
    out_path: &Path,
    fmt: &str,
) -> Result<(), String> {
    let mut cmd = Command::new(ffmpeg_bin);
    cmd.args(["-y", "-i", input_path]);
    if let Some(idx) = map_audio_idx {
        cmd.args(["-map", &format!("0:a:{idx}")]);
    }
    cmd.args(["-vn", "-ar", "16000", "-ac", "1"]);
    match fmt {
        "mp3" => {
            cmd.args(["-c:a", "libmp3lame", "-b:a", "64k"]);
        }
        "m4a" => {
            cmd.args(["-c:a", "aac", "-b:a", "64k"]);
        }
        _ => {
            cmd.args(["-c:a", "pcm_s16le"]);
        }
    }
    cmd.arg(out_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    configure_hidden_command(&mut cmd);

    let out = cmd.output().map_err(|e| format!("Failed to run FFmpeg: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let tail: String = stderr
            .chars()
            .rev()
            .take(300)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        Err(format!("FFmpeg failed: {}", tail.trim()))
    }
}

fn is_special_whisper_token(text: &str) -> bool {
    let t = text.trim();
    if t.is_empty() {
        return true;
    }
    if t.starts_with('[') && t.ends_with(']') {
        return true;
    }
    let lower = t.to_lowercase();
    matches!(
        lower.as_str(),
        "(music)" | "(applause)" | "(silence)" | "(singing)" | "♪" | "♪♪"
    )
}

fn push_distributed_segment(rows: &mut Vec<String>, text: &str, seg_start: f64, seg_end: f64) {
    let tokens: Vec<&str> = text
        .split_whitespace()
        .filter(|tok| !is_special_whisper_token(tok))
        .collect();
    if tokens.is_empty() {
        return;
    }
    let safe_start = seg_start.max(0.0);
    let safe_end = seg_end.max(safe_start + 0.15);
    let total_weight: usize = tokens.iter().map(|t| t.len().max(1)).sum();
    let span = safe_end - safe_start;
    let mut cursor = safe_start;
    for (idx, tok) in tokens.iter().enumerate() {
        let w = tok.len().max(1) as f64;
        let step = (w / total_weight as f64) * span;
        let ws = cursor;
        let we = if idx + 1 == tokens.len() {
            safe_end.max(ws + 0.04)
        } else {
            (ws + step).max(ws + 0.04)
        };
        cursor = we;
        rows.push(format!("[{ws:.2}-{we:.2}] {tok}"));
    }
}

/// Parses `whisper-cli -ojf` JSON into VirtualDJ `#CUSTOM` `[start-end] word` lines.
pub fn parse_whisper_cpp_json_to_vdj_words(json_str: &str) -> Result<(String, usize), String> {
    let val: serde_json::Value =
        serde_json::from_str(json_str).map_err(|e| format!("Invalid whisper.cpp JSON: {e}"))?;
    let segments = val
        .get("transcription")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "whisper.cpp JSON missing 'transcription' array.".to_string())?;

    let mut rows: Vec<String> = Vec::new();
    for seg in segments {
        let seg_from = seg
            .get("offsets")
            .and_then(|o| o.get("from"))
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0)
            / 1000.0;
        let seg_to = seg
            .get("offsets")
            .and_then(|o| o.get("to"))
            .and_then(|v| v.as_f64())
            .unwrap_or((seg_from + 0.5) * 1000.0)
            / 1000.0;
        let seg_text = seg.get("text").and_then(|v| v.as_str()).unwrap_or("").trim();
        if seg_text.is_empty() || is_special_whisper_token(seg_text) {
            continue;
        }

        let mut seg_rows: Vec<String> = Vec::new();
        if let Some(tokens) = seg.get("tokens").and_then(|v| v.as_array()) {
            let mut cur_word = String::new();
            let mut cur_start = seg_from;
            let mut cur_end = seg_from;

            let flush = |word: &mut String, start: f64, end: f64, out: &mut Vec<String>| {
                let clean = word.trim().to_string();
                word.clear();
                if clean.is_empty() || is_special_whisper_token(&clean) {
                    return;
                }
                let s = start.max(seg_from).min(seg_to.max(seg_from));
                let e = end.max(s + 0.04).min(seg_to.max(s + 0.04));
                out.push(format!("[{s:.2}-{e:.2}] {clean}"));
            };

            for tok in tokens {
                let raw_text = tok.get("text").and_then(|v| v.as_str()).unwrap_or("");
                if raw_text.is_empty() || raw_text.trim().starts_with("[_") || is_special_whisper_token(raw_text) {
                    continue;
                }
                let from_ms = tok
                    .get("offsets")
                    .and_then(|o| o.get("from"))
                    .and_then(|v| v.as_f64())
                    .unwrap_or(seg_from * 1000.0);
                let to_ms = tok
                    .get("offsets")
                    .and_then(|o| o.get("to"))
                    .and_then(|v| v.as_f64())
                    .unwrap_or(from_ms + 50.0);
                let t_start = from_ms / 1000.0;
                let t_end = to_ms / 1000.0;

                if raw_text.starts_with(' ') && !cur_word.is_empty() {
                    flush(&mut cur_word, cur_start, cur_end, &mut seg_rows);
                    cur_word.push_str(raw_text.trim_start());
                    cur_start = t_start;
                    cur_end = t_end;
                } else if cur_word.is_empty() {
                    cur_word.push_str(raw_text.trim_start());
                    cur_start = t_start;
                    cur_end = t_end;
                } else {
                    cur_word.push_str(raw_text);
                    cur_end = cur_end.max(t_end);
                }
            }
            if !cur_word.is_empty() {
                flush(&mut cur_word, cur_start, cur_end, &mut seg_rows);
            }
        }

        if seg_rows.is_empty() {
            push_distributed_segment(&mut rows, seg_text, seg_from, seg_to);
        } else {
            rows.extend(seg_rows);
        }
    }

    if rows.is_empty() {
        return Err("Whisper did not detect any lyric words in this audio.".to_string());
    }
    let count = rows.len();
    Ok((format!("#CUSTOM\n{}\n", rows.join("\n")), count))
}

/// Parses OpenAI/Groq `verbose_json` responses into VirtualDJ `#CUSTOM` `[start-end] word` lines.
pub fn parse_openai_verbose_json_to_vdj_words(json_str: &str) -> Result<(String, usize), String> {
    let val: serde_json::Value =
        serde_json::from_str(json_str).map_err(|e| format!("Invalid Whisper API JSON: {e}"))?;
    let mut rows: Vec<String> = Vec::new();

    if let Some(words) = val.get("words").and_then(|v| v.as_array()) {
        for w in words {
            let text = w
                .get("word")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if text.is_empty() || is_special_whisper_token(text) {
                continue;
            }
            let start = w.get("start").and_then(|v| v.as_f64()).unwrap_or(0.0).max(0.0);
            let end = w
                .get("end")
                .and_then(|v| v.as_f64())
                .unwrap_or(start + 0.08)
                .max(start + 0.04);
            rows.push(format!("[{start:.2}-{end:.2}] {text}"));
        }
    }

    if rows.is_empty() {
        if let Some(segments) = val.get("segments").and_then(|v| v.as_array()) {
            for seg in segments {
                let text = seg.get("text").and_then(|v| v.as_str()).unwrap_or("").trim();
                let start = seg.get("start").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let end = seg.get("end").and_then(|v| v.as_f64()).unwrap_or(start + 1.0);
                push_distributed_segment(&mut rows, text, start, end);
            }
        }
    }

    if rows.is_empty() {
        return Err("Cloud Whisper did not return any lyric words.".to_string());
    }
    let count = rows.len();
    Ok((format!("#CUSTOM\n{}\n", rows.join("\n")), count))
}

/// Converts standard `.lrc` synced lines into VirtualDJ `#CUSTOM` `[start-end] word` lines.
pub fn lrc_to_vdj_words_text(lrc: &str) -> Option<(String, usize)> {
    static LRC_RE: OnceLock<Regex> = OnceLock::new();
    let re = LRC_RE.get_or_init(|| Regex::new(r"^\s*\[(\d{1,3}):(\d{2}(?:\.\d+)?)\]\s*(.*)$").unwrap());
    let mut timed: Vec<(f64, String)> = Vec::new();
    for line in lrc.replace("\r\n", "\n").split('\n') {
        if let Some(caps) = re.captures(line) {
            let mins: f64 = caps[1].parse().unwrap_or(0.0);
            let secs: f64 = caps[2].parse().unwrap_or(0.0);
            timed.push((mins * 60.0 + secs, caps[3].trim().to_string()));
        }
    }
    if timed.is_empty() {
        return None;
    }
    timed.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let mut rows: Vec<String> = Vec::new();
    for i in 0..timed.len() {
        let (start, ref text) = timed[i];
        if text.is_empty() {
            continue;
        }
        let end = match timed.get(i + 1) {
            Some((ns, nt)) if nt.is_empty() => (*ns).max(start + 0.15),
            Some((ns, _)) => (*ns - 0.05).min(start + 6.0).max(start + 0.5),
            None => start + 4.0,
        };
        push_distributed_segment(&mut rows, text, start, end);
    }
    if rows.is_empty() {
        return None;
    }
    let count = rows.len();
    Some((format!("#CUSTOM\n{}\n", rows.join("\n")), count))
}

fn verify_sha256_hex(actual: &str, expected: Option<&str>) -> Result<(), String> {
    if let Some(exp) = expected {
        if !actual.eq_ignore_ascii_case(exp.trim()) {
            return Err(format!(
                "Download SHA-256 verification failed (expected {exp}, got {actual})."
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_sha256_hex_digest() {
        let digest = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
        assert!(verify_sha256_hex(digest, None).is_ok());
        assert!(verify_sha256_hex(digest, Some(digest)).is_ok());
        assert!(verify_sha256_hex(digest, Some(&digest.to_uppercase())).is_ok());
        assert!(verify_sha256_hex(digest, Some("0000")).is_err());
    }

    #[test]
    fn model_specs_have_pinned_sha256_digests() {
        assert!(!MODEL_SPECS.is_empty());
        for spec in MODEL_SPECS {
            let digest = spec
                .sha256
                .unwrap_or_else(|| panic!("model {} is missing a pinned SHA-256 digest", spec.id));
            assert_eq!(
                digest.len(),
                64,
                "model {} SHA-256 digest must be 64 hex chars",
                spec.id
            );
            assert!(
                digest
                    .bytes()
                    .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')),
                "model {} SHA-256 digest must be lowercase hex",
                spec.id
            );
        }
    }

    #[test]
    fn parses_whisper_cpp_full_json_tokens() {
        let json = r#"{
          "transcription": [
            {
              "offsets": { "from": 1000, "to": 3000 },
              "text": " Hello world!",
              "tokens": [
                { "text": "[_BEG_]", "offsets": { "from": 1000, "to": 1000 } },
                { "text": " Hel", "offsets": { "from": 1100, "to": 1400 } },
                { "text": "lo", "offsets": { "from": 1400, "to": 1700 } },
                { "text": " world", "offsets": { "from": 1800, "to": 2500 } },
                { "text": "!", "offsets": { "from": 2500, "to": 2600 } }
              ]
            }
          ]
        }"#;
        let (txt, cnt) = parse_whisper_cpp_json_to_vdj_words(json).unwrap();
        assert_eq!(cnt, 2);
        assert!(txt.starts_with("#CUSTOM\n"));
        assert!(txt.contains("[1.10-1.70] Hello"));
        assert!(txt.contains("[1.80-2.60] world!"));
    }

    #[test]
    fn parses_openai_verbose_json_words() {
        let json = r#"{
          "words": [
            { "word": "Turn", "start": 2.1, "end": 2.4 },
            { "word": "up", "start": 2.5, "end": 2.9 }
          ]
        }"#;
        let (txt, cnt) = parse_openai_verbose_json_to_vdj_words(json).unwrap();
        assert_eq!(cnt, 2);
        assert!(txt.contains("[2.10-2.40] Turn"));
        assert!(txt.contains("[2.50-2.90] up"));
    }

    #[test]
    fn converts_lrc_to_vdj_words() {
        let lrc = "[00:10.00] Hello world\n[00:12.00]\n[00:15.00] Next line\n";
        let (txt, cnt) = lrc_to_vdj_words_text(lrc).unwrap();
        assert_eq!(cnt, 4);
        assert!(txt.contains("Hello"));
        assert!(txt.contains("line"));
    }
}
