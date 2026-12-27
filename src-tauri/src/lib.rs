mod ai_lyrics;
mod lyrics_online;
mod media_server;
mod paths;
mod vdj_database;
mod vdj_lyrics;
mod vdj_stems;
mod vdj_video_fx;
mod video_cache;

use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use rand::RngCore;
use regex::{NoExpand, Regex};
use reqwest::header::{ACCEPT, AUTHORIZATION, LOCATION, USER_AGENT};
use reqwest::redirect::Policy;
use semver::Version;
use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{Emitter, Manager, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};
use tokio::sync::oneshot;
use url::Url;

use ai_lyrics::{
    AiLyricsManager, AiLyricsStatus, AiTranscribeResult, BatchPopulateLyricsArgs,
    BatchPopulateLyricsResult, TranscribeTrackArgs,
};
use lyrics_online::{
    search_online_lyrics as online_lyrics_search, OnlineLyricsCandidate, SearchOnlineLyricsArgs,
};
use media_server::start_media_server;
use paths::{normalize_path_str, write_text_file_atomic};
use vdj_database::{
    escape_xml_attr, forget_vdj_edit_file, list_vdj_library_edits as db_list_library_edits,
    lookup_vdj_track_meta as db_lookup_track_meta, remember_vdj_edit_file,
    rename_vdj_edit_in_cache, search_vdj_songs as db_search_vdj_songs, warm_vdj_library_cache,
    SearchVdjSongsArgs, SearchVdjSongsResult, VdjDatabaseTrackMeta, VdjLibraryEditEntry,
};
use vdj_lyrics::{
    count_pending_lyric_drafts as lyrics_count_drafts, lookup_vdj_lyrics as lyrics_lookup,
    sync_all_pending_lyric_drafts as lyrics_sync_all_drafts,
    sync_lyrics_to_vdj_extra_db as lyrics_sync, BatchSyncDraftsResult, LookupLyricsArgs,
    SyncLyricsArgs, SyncLyricsToVdjResult, VdjRawLyricsResult,
};
use vdj_stems::{StemBundleEntry, VdjStemsManager};
use vdj_video_fx::{discover_installed_vdj_video_fx, DiscoveredVdjVideoFx};
use video_cache::{CacheQuality, VideoCacheManager, VideoCacheSummary};

const GITHUB_REPO: &str = "djsoup/remix-soup";
const RELEASES_WEB_URL: &str = "https://github.com/djsoup/remix-soup/releases";
const APP_TITLE: &str = "Remix Soup — VirtualDJ Video Edit Studio";
const APP_SHORT_TITLE: &str = "Remix Soup";

struct PendingUpdate(Mutex<Option<Update>>);

struct AppShellState {
    splash_started_at: Instant,
    main_revealed: AtomicBool,
    last_fullscreen: AtomicBool,
    allow_close: AtomicBool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContentResult {
    pub file_path: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePathResult {
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatFileResult {
    pub exists: bool,
    pub size: u64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedMediaResult {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub kind: String,
    pub meta: Option<VdjDatabaseTrackMeta>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteEditResult {
    pub deleted: bool,
    pub existed: bool,
    pub trashed: bool,
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameEditResult {
    pub old_path: String,
    pub new_path: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    available: bool,
    current_version: String,
    latest_version: Option<String>,
    notes: Option<String>,
    release_url: String,
    can_install: bool,
    message: String,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: Option<String>,
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    url: String,
    #[allow(dead_code)]
    browser_download_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PickMediaArgs {
    multi: Option<bool>,
    title: Option<String>,
    kind: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveLrcArgs {
    file_path: Option<String>,
    default_path: Option<String>,
    content: String,
}

fn configured_updater_pubkey(app: &tauri::AppHandle) -> String {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string()
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn perform_exit_cleanup(app: &tauri::AppHandle) {
    app.state::<VideoCacheManager>().cancel_queue();
    app.state::<VdjStemsManager>().cancel_all();
    app.state::<AiLyricsManager>().cancel_batch();
    let _ = app.save_window_state(StateFlags::all());
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.close();
    }
}

fn update_splash_status(app: &tauri::AppHandle, text: &str, pct: u32) {
    if let Some(splash) = app.get_webview_window("splash") {
        let safe_text = serde_json::to_string(text).unwrap_or_else(|_| "\"\"".to_string());
        let js = format!("window.__setSplashStatus && window.__setSplashStatus({safe_text}, {pct});");
        let _ = splash.eval(&js);
    }
}

fn reveal_main_window(app: &tauri::AppHandle) {
    let state = app.state::<AppShellState>();
    if state.main_revealed.swap(true, Ordering::SeqCst) {
        return;
    }

    update_splash_status(app, "Ready — launching workspace…", 100);
    let elapsed = state.splash_started_at.elapsed();
    let min_display = Duration::from_millis(1200);
    let delay = min_display
        .checked_sub(elapsed)
        .unwrap_or_else(|| Duration::from_millis(150));
    let app_clone = app.clone();
    thread::spawn(move || {
        thread::sleep(delay);
        if let Some(main) = app_clone.get_webview_window("main") {
            let _ = main.restore_state(StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED);
            let _ = main.show();
            let _ = main.set_fullscreen(true);
            let _ = main.set_focus();
            app_clone
                .state::<AppShellState>()
                .last_fullscreen
                .store(true, Ordering::SeqCst);
            let _ = main.emit("window:fullscreenChanged", true);
        }
        if let Some(splash) = app_clone.get_webview_window("splash") {
            let _ = splash.close();
        }
    });
}

fn is_allowed_webview_url(url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "about" => true,
        "http" | "https" => match url.host_str() {
            Some("tauri.localhost") => true,
            #[cfg(debug_assertions)]
            Some("localhost") | Some("127.0.0.1") => true,
            _ => false,
        },
        _ => false,
    }
}

fn parse_semver_tag(tag: &str) -> Option<Version> {
    let cleaned = tag.trim().trim_start_matches(['v', 'V']);
    Version::parse(cleaned).ok()
}

fn extract_filename_from_url(raw_url: &str) -> Option<String> {
    let parsed = Url::parse(raw_url).ok()?;
    let seg = parsed.path_segments()?.next_back()?.trim();
    if seg.is_empty() {
        None
    } else {
        Some(seg.to_string())
    }
}

fn platform_manifest_keys() -> &'static [&'static str] {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        &["windows-x86_64-nsis", "windows-x86_64"]
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        &["darwin-aarch64", "darwin-universal"]
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        &["darwin-x86_64", "darwin-universal"]
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        &["linux-x86_64-appimage", "linux-x86_64"]
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64"),
    )))]
    {
        &[]
    }
}

fn find_manifest_platform(
    manifest: &serde_json::Value,
    keys: &[&'static str],
) -> Option<(&'static str, String)> {
    let platforms = manifest.get("platforms")?.as_object()?;
    for key in keys {
        if let Some(entry) = platforms.get(*key) {
            if let Some(url_str) = entry.get("url").and_then(|v| v.as_str()) {
                if let Some(filename) = extract_filename_from_url(url_str) {
                    return Some((*key, filename));
                }
            }
        }
    }
    None
}

fn ensure_https_url(raw_url: &str, label: &str) -> Result<(), String> {
    let parsed = Url::parse(raw_url).map_err(|e| format!("Invalid {label}: {e}"))?;
    if parsed.scheme() != "https" {
        return Err(format!("{label} must use https:// (got '{}').", parsed.scheme()));
    }
    Ok(())
}

fn rewrite_manifest_platform_urls(
    manifest: &mut serde_json::Value,
    keys: &[&str],
    new_url: &str,
) -> Result<(), String> {
    ensure_https_url(new_url, "Updater asset URL")?;
    let platforms = manifest
        .get_mut("platforms")
        .and_then(|p| p.as_object_mut())
        .ok_or_else(|| "Manifest missing 'platforms' object".to_string())?;
    let mut rewritten = 0usize;
    for key in keys {
        if let Some(entry) = platforms.get_mut(*key).and_then(|e| e.as_object_mut()) {
            entry.insert("url".to_string(), serde_json::Value::String(new_url.to_string()));
            rewritten += 1;
        }
    }
    if rewritten == 0 {
        return Err(format!("Manifest missing platform entries {:?}", keys));
    }
    Ok(())
}

fn validate_github_api_asset_url(raw_url: &str) -> Result<(), String> {
    let parsed = Url::parse(raw_url).map_err(|e| format!("Invalid GitHub asset URL: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("GitHub asset URL must use https://.".to_string());
    }
    if parsed.host_str() != Some("api.github.com") {
        return Err("GitHub asset URL must target api.github.com.".to_string());
    }
    Ok(())
}

fn serve_manifest_once(json_body: String) -> Result<Url, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to bind local updater loopback: {e}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Failed to configure updater loopback timeout: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read loopback address: {e}"))?
        .port();

    let mut rand_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut rand_bytes);
    let token = hex::encode(rand_bytes);
    let expected_path = format!("/{token}/latest.json");
    let expected_path_thread = expected_path.clone();

    thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(15);
        while Instant::now() < deadline {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
                    let mut buf = [0u8; 4096];
                    let n = stream.read(&mut buf).unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let req_path = req
                        .lines()
                        .next()
                        .and_then(|line| line.split_whitespace().nth(1))
                        .unwrap_or("");
                    if req_path == expected_path_thread {
                        let bytes = json_body.as_bytes();
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                            bytes.len()
                        );
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.write_all(bytes);
                        let _ = stream.flush();
                        break;
                    } else {
                        let body = b"Forbidden";
                        let resp = format!(
                            "HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.write_all(body);
                        let _ = stream.flush();
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(25));
                }
                Err(_) => break,
            }
        }
    });

    Url::parse(&format!("http://127.0.0.1:{port}{expected_path}"))
        .map_err(|e| format!("Invalid loopback URL: {e}"))
}

async fn resolve_asset_download_url(
    no_redirect_client: &reqwest::Client,
    asset_api_url: &str,
    token: &str,
    user_agent: &str,
) -> Result<String, String> {
    validate_github_api_asset_url(asset_api_url)?;
    let resp = no_redirect_client
        .get(asset_api_url)
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .header(ACCEPT, "application/octet-stream")
        .header(USER_AGENT, user_agent)
        .send()
        .await
        .map_err(|e| format!("Failed to resolve release asset: {e}"))?;

    if resp.status().is_redirection() {
        let loc = resp
            .headers()
            .get(LOCATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| "GitHub release asset redirect missing Location header".to_string())?;
        ensure_https_url(loc, "GitHub release asset redirect URL")?;
        return Ok(loc.to_string());
    }

    if resp.status().is_success() {
        ensure_https_url(asset_api_url, "GitHub release asset URL")?;
        return Ok(asset_api_url.to_string());
    }

    Err(format!(
        "GitHub returned HTTP {} while resolving release asset.",
        resp.status()
    ))
}

fn apply_default_path(
    mut builder: tauri_plugin_dialog::FileDialogBuilder<tauri::Wry>,
    default_path: Option<&str>,
) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    if let Some(raw) = default_path {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let p = Path::new(trimmed);
            if let Some(parent) = p.parent() {
                if parent.is_dir() {
                    builder = builder.set_directory(parent);
                }
            }
            if let Some(name) = p.file_name() {
                builder = builder.set_file_name(name.to_string_lossy().as_ref());
            }
        }
    }
    builder
}

fn ensure_extension(path_str: String, ext: &str) -> String {
    let dot_ext = format!(".{ext}");
    if path_str.to_lowercase().ends_with(&dot_ext) {
        path_str
    } else {
        format!("{path_str}{dot_ext}")
    }
}

fn is_video_extension(path: &Path) -> bool {
    let ext = path
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    matches!(ext.as_str(), "mp4" | "mov" | "m4v" | "webm" | "mkv" | "avi")
}

// ============================================================================
// Desktop Shell & Updater Commands
// ============================================================================

#[tauri::command]
fn app_ready(app: tauri::AppHandle) {
    reveal_main_window(&app);
}

#[tauri::command]
fn get_app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
fn set_window_theme(window: WebviewWindow, mode: String) -> Result<(), String> {
    let theme = match mode.as_str() {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    };
    window.set_theme(theme).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|e| format!("Invalid URL: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http:// and https:// URLs can be opened externally.".to_string());
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| format!("Failed to open browser: {e}"))
}

#[tauri::command]
async fn check_for_update(
    app: tauri::AppHandle,
    github_token: Option<String>,
    pending: tauri::State<'_, PendingUpdate>,
) -> Result<UpdateCheckResult, String> {
    let current_str = app.package_info().version.to_string();
    let current_ver = parse_semver_tag(&current_str).unwrap_or_else(|| Version::new(0, 0, 0));
    let pubkey = configured_updater_pubkey(&app);

    let token = github_token.unwrap_or_default().trim().to_string();
    if token.is_empty() {
        return Ok(UpdateCheckResult {
            available: false,
            current_version: current_str,
            latest_version: None,
            notes: None,
            release_url: RELEASES_WEB_URL.to_string(),
            can_install: false,
            message: "Add a read-only GitHub PAT (Contents: Read-only) to check private releases, or open Releases in your browser.".to_string(),
        });
    }

    let user_agent = format!("remix-soup/{current_str}");
    let api_client = reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let no_redirect_client = reqwest::Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let latest_api = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");
    let resp = api_client
        .get(&latest_api)
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .header(ACCEPT, "application/vnd.github+json")
        .header(USER_AGENT, &user_agent)
        .send()
        .await
        .map_err(|e| format!("Unable to reach GitHub Releases: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let hint = if status.as_u16() == 401 || status.as_u16() == 403 {
            "Check that your GitHub PAT has Contents: Read-only access to djsoup/remix-soup."
        } else if status.as_u16() == 404 {
            "No published release found or token lacks access to this private repo."
        } else {
            "Please try again later."
        };
        return Err(format!("GitHub API returned HTTP {status}. {hint}"));
    }

    let release: GithubRelease = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse GitHub release metadata: {e}"))?;

    let release_url = release
        .html_url
        .clone()
        .unwrap_or_else(|| RELEASES_WEB_URL.to_string());
    let latest_ver = parse_semver_tag(&release.tag_name)
        .ok_or_else(|| format!("Release tag '{}' is not valid SemVer.", release.tag_name))?;
    let latest_str = latest_ver.to_string();

    if latest_ver <= current_ver {
        if let Ok(mut guard) = pending.0.lock() {
            *guard = None;
        }
        return Ok(UpdateCheckResult {
            available: false,
            current_version: current_str,
            latest_version: Some(latest_str),
            notes: release.body,
            release_url,
            can_install: false,
            message: format!("You're up to date (v{current_ver})."),
        });
    }

    let manifest_asset = release.assets.iter().find(|a| a.name == "latest.json");
    if pubkey.is_empty() || manifest_asset.is_none() {
        return Ok(UpdateCheckResult {
            available: true,
            current_version: current_str,
            latest_version: Some(latest_str.clone()),
            notes: release.body,
            release_url,
            can_install: false,
            message: format!(
                "Version v{latest_str} is available on GitHub Releases (signed in-app install activates once updater signing key is configured)."
            ),
        });
    }

    let manifest_signed_url = resolve_asset_download_url(
        &no_redirect_client,
        &manifest_asset.unwrap().url,
        &token,
        &user_agent,
    )
    .await?;

    let manifest_resp = api_client
        .get(&manifest_signed_url)
        .header(USER_AGENT, &user_agent)
        .send()
        .await
        .map_err(|e| format!("Failed to download latest.json: {e}"))?;
    if !manifest_resp.status().is_success() {
        return Err(format!(
            "Failed to download latest.json (HTTP {}).",
            manifest_resp.status()
        ));
    }
    let mut manifest: serde_json::Value = manifest_resp
        .json()
        .await
        .map_err(|e| format!("Invalid latest.json format: {e}"))?;

    let Some((_, asset_filename)) =
        find_manifest_platform(&manifest, platform_manifest_keys())
    else {
        return Ok(UpdateCheckResult {
            available: true,
            current_version: current_str,
            latest_version: Some(latest_str.clone()),
            notes: release.body,
            release_url,
            can_install: false,
            message: format!(
                "Version v{latest_str} is available, but no signed updater asset was found for this platform."
            ),
        });
    };

    let Some(target_asset) = release.assets.iter().find(|a| a.name == asset_filename) else {
        return Ok(UpdateCheckResult {
            available: true,
            current_version: current_str,
            latest_version: Some(latest_str.clone()),
            notes: release.body,
            release_url,
            can_install: false,
            message: format!(
                "Version v{latest_str} is available, but asset '{asset_filename}' is missing from the release."
            ),
        });
    };

    let asset_signed_url = resolve_asset_download_url(
        &no_redirect_client,
        &target_asset.url,
        &token,
        &user_agent,
    )
    .await?;
    rewrite_manifest_platform_urls(&mut manifest, platform_manifest_keys(), &asset_signed_url)?;

    let loopback_url = serve_manifest_once(manifest.to_string())?;
    let updater = app
        .updater_builder()
        .endpoints(vec![loopback_url])
        .map_err(|e| format!("Updater endpoint error: {e}"))?
        .build()
        .map_err(|e| format!("Updater init error: {e}"))?;

    match updater.check().await {
        Ok(Some(update)) => {
            if let Ok(mut guard) = pending.0.lock() {
                *guard = Some(update);
            }
            Ok(UpdateCheckResult {
                available: true,
                current_version: current_str,
                latest_version: Some(latest_str.clone()),
                notes: release.body,
                release_url,
                can_install: true,
                message: format!("Update v{latest_str} is ready to install."),
            })
        }
        Ok(None) => Ok(UpdateCheckResult {
            available: false,
            current_version: current_str,
            latest_version: Some(latest_str),
            notes: release.body,
            release_url,
            can_install: false,
            message: format!("You're up to date (v{current_ver})."),
        }),
        Err(e) => Err(format!("Update verification failed: {e}")),
    }
}

#[tauri::command]
async fn install_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
    cache_mgr: tauri::State<'_, VideoCacheManager>,
) -> Result<(), String> {
    let update = {
        let mut guard = pending
            .0
            .lock()
            .map_err(|_| "Updater state lock poisoned".to_string())?;
        guard.take()
    }
    .ok_or_else(|| "No verified update is waiting to install.".to_string())?;

    let progress_handle = app.clone();
    let finish_handle = app.clone();
    let mut downloaded_total: u64 = 0;

    update
        .download_and_install(
            move |chunk_length, content_length| {
                downloaded_total += chunk_length as u64;
                let _ = progress_handle.emit(
                    "app://update-progress",
                    serde_json::json!({
                        "stage": "downloading",
                        "downloaded": downloaded_total,
                        "total": content_length,
                    }),
                );
            },
            move || {
                let _ = finish_handle.emit(
                    "app://update-progress",
                    serde_json::json!({ "stage": "installing" }),
                );
            },
        )
        .await
        .map_err(|e| format!("Failed to install update: {e}"))?;

    cache_mgr.cancel_queue();
    app.state::<AiLyricsManager>().cancel_batch();
    app.state::<AppShellState>()
        .allow_close
        .store(true, Ordering::SeqCst);
    let _ = app.save_window_state(StateFlags::all());
    app.restart();
}

#[tauri::command]
fn window_get_fullscreen(app: tauri::AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false)
}

#[tauri::command]
fn window_toggle_fullscreen(app: tauri::AppHandle) -> bool {
    let Some(win) = app.get_webview_window("main") else {
        return false;
    };
    let next = !win.is_fullscreen().unwrap_or(false);
    let _ = win.set_fullscreen(next);
    app.state::<AppShellState>()
        .last_fullscreen
        .store(next, Ordering::SeqCst);
    let _ = win.emit("window:fullscreenChanged", next);
    next
}

#[tauri::command]
fn window_minimize(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.minimize();
    }
}

#[tauri::command]
fn window_close(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.close();
    }
}

#[tauri::command]
fn window_confirm_close(app: tauri::AppHandle) {
    app.state::<AppShellState>()
        .allow_close
        .store(true, Ordering::SeqCst);
    perform_exit_cleanup(&app);
    app.exit(0);
}

// ============================================================================
// File & Dialog Commands
// ============================================================================

#[tauri::command]
async fn open_vdj_edit_dialog(app: tauri::AppHandle) -> Result<Option<FileContentResult>, String> {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("Open VirtualDJ Edit File")
        .add_filter("VirtualDJ Edit Files", &["vdjedit"])
        .add_filter("All Files", &["*"])
        .pick_file(move |fp| {
            let _ = tx.send(fp.and_then(|p| p.into_path().ok()));
        });

    let Some(path_buf) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let file_path = path_buf.to_string_lossy().to_string();
    let content = fs::read_to_string(&path_buf).map_err(|e| e.to_string())?;
    remember_vdj_edit_file(&file_path, Some(&content));
    Ok(Some(FileContentResult { file_path, content }))
}

const MAX_VDJEDIT_BYTES: u64 = 16 * 1024 * 1024;

fn validate_vdjedit_path(file_path: &str) -> Result<PathBuf, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("File path is empty.".to_string());
    }
    if !trimmed.to_lowercase().ends_with(".vdjedit") {
        return Err("Only .vdjedit files are permitted for direct text read/write.".to_string());
    }
    Ok(PathBuf::from(trimmed))
}

#[tauri::command]
async fn read_text_file(file_path: String) -> Result<FileContentResult, String> {
    tokio::task::spawn_blocking(move || {
        let path = validate_vdjedit_path(&file_path)?;
        let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
        if meta.len() > MAX_VDJEDIT_BYTES {
            return Err(format!(
                "Refusing to read .vdjedit larger than {} MB.",
                MAX_VDJEDIT_BYTES / (1024 * 1024)
            ));
        }
        let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        let norm = path.to_string_lossy().to_string();
        remember_vdj_edit_file(&norm, Some(&content));
        Ok(FileContentResult {
            file_path: norm,
            content,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_save_vdj_edit_path(
    app: tauri::AppHandle,
    default_path: Option<String>,
) -> Result<Option<FilePathResult>, String> {
    let (tx, rx) = oneshot::channel();
    let builder = app
        .dialog()
        .file()
        .set_title("Save VirtualDJ Edit File")
        .add_filter("VirtualDJ Edit Files", &["vdjedit"]);
    let builder = apply_default_path(builder, default_path.as_deref());
    builder.save_file(move |fp| {
        let _ = tx.send(fp.and_then(|p| p.into_path().ok()));
    });

    let Some(path_buf) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let target = ensure_extension(path_buf.to_string_lossy().to_string(), "vdjedit");
    Ok(Some(FilePathResult { file_path: target }))
}

#[tauri::command]
async fn save_vdj_edit_dialog(
    app: tauri::AppHandle,
    default_path: Option<String>,
    content: String,
) -> Result<Option<FilePathResult>, String> {
    let (tx, rx) = oneshot::channel();
    let builder = app
        .dialog()
        .file()
        .set_title("Save VirtualDJ Edit File")
        .add_filter("VirtualDJ Edit Files", &["vdjedit"]);
    let builder = apply_default_path(builder, default_path.as_deref());
    builder.save_file(move |fp| {
        let _ = tx.send(fp.and_then(|p| p.into_path().ok()));
    });

    let Some(path_buf) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let target = ensure_extension(path_buf.to_string_lossy().to_string(), "vdjedit");
    write_text_file_atomic(Path::new(&target), &content)?;
    remember_vdj_edit_file(&target, Some(&content));
    Ok(Some(FilePathResult { file_path: target }))
}

#[tauri::command]
async fn write_text_file(file_path: String, content: String) -> Result<FilePathResult, String> {
    tokio::task::spawn_blocking(move || {
        let path = validate_vdjedit_path(&file_path)?;
        if content.len() as u64 > MAX_VDJEDIT_BYTES {
            return Err(format!(
                "Refusing to write .vdjedit larger than {} MB.",
                MAX_VDJEDIT_BYTES / (1024 * 1024)
            ));
        }
        write_text_file_atomic(&path, &content)?;
        let norm = path.to_string_lossy().to_string();
        remember_vdj_edit_file(&norm, Some(&content));
        Ok(FilePathResult { file_path: norm })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_media(
    app: tauri::AppHandle,
    args: Option<PickMediaArgs>,
) -> Result<Vec<PickedMediaResult>, String> {
    let opts = args.unwrap_or(PickMediaArgs {
        multi: Some(false),
        title: None,
        kind: None,
    });
    let multi = opts.multi.unwrap_or(false);
    let title = opts.title.unwrap_or_else(|| "Select Media File".to_string());
    let kind = opts.kind.unwrap_or_else(|| "all".to_string());

    let mut builder = app.dialog().file().set_title(&title);
    builder = match kind.as_str() {
        "video" => builder
            .add_filter("Video Files", &["mp4", "mov", "m4v", "webm", "mkv", "avi"])
            .add_filter("All Files", &["*"]),
        "audio" => builder
            .add_filter(
                "Audio & Video Tracks",
                &["mp3", "mp4", "wav", "flac", "m4a", "aac", "ogg", "mov", "mkv"],
            )
            .add_filter("All Files", &["*"]),
        _ => builder
            .add_filter(
                "Media Files",
                &["mp4", "mp3", "mov", "m4v", "wav", "flac", "m4a", "webm", "mkv", "avi"],
            )
            .add_filter("All Files", &["*"]),
    };

    let paths = if multi {
        let (tx, rx) = oneshot::channel();
        builder.pick_files(move |fps| {
            let list = fps
                .unwrap_or_default()
                .into_iter()
                .filter_map(|p| p.into_path().ok())
                .collect::<Vec<_>>();
            let _ = tx.send(list);
        });
        rx.await.unwrap_or_default()
    } else {
        let (tx, rx) = oneshot::channel();
        builder.pick_file(move |fp| {
            let list = fp
                .and_then(|p| p.into_path().ok())
                .into_iter()
                .collect::<Vec<_>>();
            let _ = tx.send(list);
        });
        rx.await.unwrap_or_default()
    };

    tokio::task::spawn_blocking(move || {
        paths
            .into_iter()
            .filter_map(|pb| {
                let st = fs::metadata(&pb).ok()?;
                let fp = pb.to_string_lossy().to_string();
                let name = pb
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_else(|| fp.clone());
                let kind = if is_video_extension(&pb) {
                    "video"
                } else {
                    "audio"
                }
                .to_string();
                let meta = db_lookup_track_meta(&fp);
                Some(PickedMediaResult {
                    path: fp,
                    name,
                    size: st.len(),
                    kind,
                    meta,
                })
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn stat_file(file_path: String) -> StatFileResult {
    let p = Path::new(&file_path);
    let name = p
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    match fs::metadata(p) {
        Ok(st) => StatFileResult {
            exists: st.is_file(),
            size: st.len(),
            name,
        },
        Err(_) => StatFileResult {
            exists: false,
            size: 0,
            name,
        },
    }
}

// ============================================================================
// VirtualDJ Library, Metadata, Lyrics & VFX Commands
// ============================================================================

#[tauri::command]
async fn list_vdj_library_edits(force_refresh: Option<bool>) -> Result<Vec<VdjLibraryEditEntry>, String> {
    let force = force_refresh.unwrap_or(false);
    tokio::task::spawn_blocking(move || db_list_library_edits(force))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lookup_vdj_track_meta(file_path: String) -> Result<Option<VdjDatabaseTrackMeta>, String> {
    tokio::task::spawn_blocking(move || db_lookup_track_meta(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lookup_vdj_lyrics(args: LookupLyricsArgs) -> Result<Option<VdjRawLyricsResult>, String> {
    tokio::task::spawn_blocking(move || lyrics_lookup(args))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_lrc_file(
    app: tauri::AppHandle,
    args: SaveLrcArgs,
) -> Result<Option<FilePathResult>, String> {
    let content = args.content;
    let target = match args.file_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(explicit) => {
            if !explicit.to_lowercase().ends_with(".lrc") {
                return Err("Safety guard: lyrics export can only write .lrc files.".to_string());
            }
            explicit.to_string()
        }
        None => {
            let (tx, rx) = oneshot::channel();
            let builder = app
                .dialog()
                .file()
                .set_title("Save Synced Lyrics (.lrc)")
                .add_filter("Synced Lyrics (.lrc)", &["lrc"])
                .add_filter("All Files", &["*"]);
            let builder = apply_default_path(builder, args.default_path.as_deref());
            builder.save_file(move |fp| {
                let _ = tx.send(fp.and_then(|p| p.into_path().ok()));
            });
            let Some(path_buf) = rx.await.ok().flatten() else {
                return Ok(None);
            };
            ensure_extension(path_buf.to_string_lossy().to_string(), "lrc")
        }
    };

    write_text_file_atomic(Path::new(&target), &content)?;
    Ok(Some(FilePathResult { file_path: target }))
}

#[tauri::command]
async fn sync_lyrics_to_extra_db(args: SyncLyricsArgs) -> Result<SyncLyricsToVdjResult, String> {
    tokio::task::spawn_blocking(move || lyrics_sync(args))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_vdj_songs(args: SearchVdjSongsArgs) -> Result<SearchVdjSongsResult, String> {
    tokio::task::spawn_blocking(move || db_search_vdj_songs(args))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_all_pending_lyric_drafts() -> Result<BatchSyncDraftsResult, String> {
    tokio::task::spawn_blocking(lyrics_sync_all_drafts)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn count_pending_lyric_drafts() -> Result<usize, String> {
    tokio::task::spawn_blocking(lyrics_count_drafts)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_online_lyrics(
    args: SearchOnlineLyricsArgs,
) -> Result<Vec<OnlineLyricsCandidate>, String> {
    online_lyrics_search(args).await
}

#[tauri::command]
async fn ai_lyrics_get_status(
    ai_mgr: tauri::State<'_, AiLyricsManager>,
) -> Result<AiLyricsStatus, String> {
    let mgr = ai_mgr.inner().clone();
    tokio::task::spawn_blocking(move || mgr.get_status())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn ai_lyrics_download_engine(
    app: tauri::AppHandle,
    ai_mgr: tauri::State<'_, AiLyricsManager>,
    variant: String,
) -> Result<AiLyricsStatus, String> {
    let mgr = ai_mgr.inner().clone();
    mgr.download_engine(&app, &variant).await
}

#[tauri::command]
async fn ai_lyrics_download_model(
    app: tauri::AppHandle,
    ai_mgr: tauri::State<'_, AiLyricsManager>,
    model_id: String,
) -> Result<AiLyricsStatus, String> {
    let mgr = ai_mgr.inner().clone();
    mgr.download_model(&app, &model_id).await
}

#[tauri::command]
async fn ai_lyrics_transcribe_track(
    app: tauri::AppHandle,
    ai_mgr: tauri::State<'_, AiLyricsManager>,
    args: TranscribeTrackArgs,
) -> Result<AiTranscribeResult, String> {
    let mgr = ai_mgr.inner().clone();
    mgr.transcribe_track(&app, args).await
}

#[tauri::command]
fn ai_lyrics_cancel(ai_mgr: tauri::State<'_, AiLyricsManager>) {
    ai_mgr.cancel_active();
}

#[tauri::command]
async fn batch_populate_lyrics(
    app: tauri::AppHandle,
    ai_mgr: tauri::State<'_, AiLyricsManager>,
    args: BatchPopulateLyricsArgs,
) -> Result<BatchPopulateLyricsResult, String> {
    let mgr = ai_mgr.inner().clone();
    mgr.batch_populate_lyrics(&app, args).await
}

#[tauri::command]
fn batch_populate_lyrics_cancel(ai_mgr: tauri::State<'_, AiLyricsManager>) {
    ai_mgr.cancel_batch();
}

#[tauri::command]
async fn list_installed_video_fx() -> Result<Vec<DiscoveredVdjVideoFx>, String> {
    tokio::task::spawn_blocking(discover_installed_vdj_video_fx)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_vdj_edit_file(file_path: String) -> Result<DeleteEditResult, String> {
    let trimmed = file_path.trim().to_string();
    if trimmed.is_empty() || !trimmed.to_lowercase().ends_with(".vdjedit") {
        return Err("Safety guard: only .vdjedit files can be deleted.".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let normalized = normalize_path_str(&trimmed);
        let p = Path::new(&normalized);
        let existed = p.is_file();
        let mut trashed = false;
        if existed {
            match trash::delete(p) {
                Ok(()) => trashed = true,
                Err(_) => {
                    fs::remove_file(p).map_err(|e| e.to_string())?;
                    trashed = false;
                }
            }
        }
        forget_vdj_edit_file(&normalized);
        Ok(DeleteEditResult {
            deleted: true,
            existed,
            trashed,
            file_path: normalized,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn rename_vdj_edit_file(
    file_path: String,
    new_base_name: String,
) -> Result<RenameEditResult, String> {
    tokio::task::spawn_blocking(move || {
        let old_raw = file_path.trim();
        if old_raw.is_empty() || !old_raw.to_lowercase().ends_with(".vdjedit") {
            return Err("Safety guard: only .vdjedit files can be renamed.".to_string());
        }
        let old_path = normalize_path_str(old_raw);
        let raw_name = new_base_name.trim();
        let stripped_name = if raw_name.to_lowercase().ends_with(".vdjedit") {
            raw_name[..raw_name.len() - 8].trim()
        } else {
            raw_name
        };
        if stripped_name.is_empty() {
            return Err("Please enter a non-empty file name.".to_string());
        }
        if stripped_name
            .chars()
            .any(|c| matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || (c as u32) <= 0x1f)
        {
            return Err("File name contains invalid Windows filename characters.".to_string());
        }

        let final_file_name = format!("{stripped_name}.vdjedit");
        let old_p = Path::new(&old_path);
        let parent = old_p
            .parent()
            .ok_or_else(|| "Invalid .vdjedit parent folder.".to_string())?;
        let new_p = parent.join(&final_file_name);
        let new_path = normalize_path_str(&new_p.to_string_lossy());
        if new_path == old_path {
            return Ok(RenameEditResult {
                old_path,
                new_path,
                file_name: final_file_name,
            });
        }

        let is_case_only = new_path.to_lowercase() == old_path.to_lowercase();
        if !is_case_only && new_p.exists() {
            return Err(format!("A file named \"{final_file_name}\" already exists."));
        }

        fs::rename(old_p, &new_p).map_err(|e| e.to_string())?;

        // Rename companion .lrc if present
        let old_lrc = old_p.with_extension("lrc");
        let new_lrc = new_p.with_extension("lrc");
        if old_lrc != old_p && old_lrc.is_file() && !new_lrc.exists() {
            let _ = fs::rename(&old_lrc, &new_lrc);
        }

        // Sync embedded <dbi FilePath="..." FileSize="..."> atomically
        let mut updated_content: Option<String> = None;
        if let Ok(xml) = fs::read_to_string(&new_p) {
            let dbi_re = Regex::new(r"(?i)<dbi\b([^>]*)>").unwrap();
            if dbi_re.is_match(&xml) {
                let fp_re = Regex::new(r#"(?i)\bFilePath="[^"]*""#).unwrap();
                let sz_re = Regex::new(r#"(?i)\bFileSize="[^"]*""#).unwrap();
                let escaped_new = escape_xml_attr(&new_path);

                let with_path = dbi_re
                    .replace(&xml, |caps: &regex::Captures| {
                        let attrs = &caps[1];
                        if fp_re.is_match(attrs) {
                            let next = fp_re.replace(attrs, NoExpand(&format!("FilePath=\"{escaped_new}\"")));
                            format!("<dbi{next}>")
                        } else {
                            format!("<dbi FilePath=\"{escaped_new}\"{attrs}>")
                        }
                    })
                    .to_string();

                let stamp_size = |text: &str, byte_size: usize| -> String {
                    dbi_re
                        .replace(text, |caps: &regex::Captures| {
                            let attrs = &caps[1];
                            if sz_re.is_match(attrs) {
                                let next = sz_re.replace(attrs, NoExpand(&format!("FileSize=\"{byte_size}\"")));
                                format!("<dbi{next}>")
                            } else {
                                format!("<dbi{attrs} FileSize=\"{byte_size}\">")
                            }
                        })
                        .to_string()
                };

                let mut stamped = with_path;
                for _ in 0..5 {
                    let byte_len = stamped.len();
                    stamped = stamp_size(&stamped, byte_len);
                    if stamped.len() == byte_len {
                        break;
                    }
                }
                write_text_file_atomic(&new_p, &stamped)?;
                updated_content = Some(stamped);
            } else {
                updated_content = Some(xml);
            }
        }

        rename_vdj_edit_in_cache(&old_path, &new_path, updated_content.as_deref());
        Ok(RenameEditResult {
            old_path,
            new_path,
            file_name: final_file_name,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

// ============================================================================
// Video Proxy Cache & VirtualDJ Stems Commands
// ============================================================================

#[tauri::command]
fn cache_get_summary(cache_mgr: tauri::State<'_, VideoCacheManager>) -> VideoCacheSummary {
    cache_mgr.get_summary()
}

#[tauri::command]
fn cache_inspect(
    cache_mgr: tauri::State<'_, VideoCacheManager>,
    source_paths: Vec<String>,
) -> VideoCacheSummary {
    cache_mgr.inspect_sources(source_paths)
}

#[tauri::command]
fn cache_request(
    cache_mgr: tauri::State<'_, VideoCacheManager>,
    source_paths: Vec<String>,
) -> VideoCacheSummary {
    cache_mgr.request_cache(source_paths)
}

#[tauri::command]
fn cache_set_quality(
    cache_mgr: tauri::State<'_, VideoCacheManager>,
    quality: CacheQuality,
) -> VideoCacheSummary {
    cache_mgr.set_quality(quality)
}

#[tauri::command]
fn cache_cancel(cache_mgr: tauri::State<'_, VideoCacheManager>) -> VideoCacheSummary {
    cache_mgr.cancel_queue()
}

#[tauri::command]
fn cache_clear(cache_mgr: tauri::State<'_, VideoCacheManager>) -> VideoCacheSummary {
    cache_mgr.clear_cache()
}

#[tauri::command]
fn stems_get_all(stems_mgr: tauri::State<'_, VdjStemsManager>) -> HashMap<String, StemBundleEntry> {
    stems_mgr.get_all_entries()
}

#[tauri::command]
fn stems_prepare(
    stems_mgr: tauri::State<'_, VdjStemsManager>,
    source_paths: Vec<String>,
) -> HashMap<String, StemBundleEntry> {
    stems_mgr.prepare_stems_background(source_paths);
    stems_mgr.get_all_entries()
}

#[tauri::command]
async fn stems_pick_and_link(
    app: tauri::AppHandle,
    stems_mgr: tauri::State<'_, VdjStemsManager>,
    source_path: String,
) -> Result<Option<StemBundleEntry>, String> {
    if source_path.trim().is_empty() {
        return Ok(None);
    }
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("Select VirtualDJ .vdjstems File")
        .add_filter("VirtualDJ Stems Files", &["vdjstems"])
        .add_filter("All Files", &["*"])
        .pick_file(move |fp| {
            let _ = tx.send(fp.and_then(|p| p.into_path().ok()));
        });

    let Some(picked) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let picked_str = picked.to_string_lossy().to_string();
    let mgr = stems_mgr.inner().clone();
    let entry = tokio::task::spawn_blocking(move || {
        mgr.prepare_stems_sync(&source_path, Some(&picked_str))
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(Some(entry))
}

// ============================================================================
// Application Boot
// ============================================================================

pub fn run() {
    let media_server = start_media_server().expect("Failed to start local media streaming server");
    let media_base = media_server.base_url.clone();
    let cache_mgr = VideoCacheManager::new();
    let stems_mgr = VdjStemsManager::new();
    let ai_lyrics_mgr = AiLyricsManager::new();

    tauri::Builder::default()
        .manage(PendingUpdate(Mutex::new(None)))
        .manage(AppShellState {
            splash_started_at: Instant::now(),
            main_revealed: AtomicBool::new(false),
            last_fullscreen: AtomicBool::new(false),
            allow_close: AtomicBool::new(false),
        })
        .manage(cache_mgr.clone())
        .manage(stems_mgr.clone())
        .manage(ai_lyrics_mgr)
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            if !configured_updater_pubkey(app.handle()).is_empty() {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
            }

            cache_mgr.set_app_handle(app.handle().clone());
            stems_mgr.set_app_handle(app.handle().clone());

            // 1. Show studio splash screen immediately
            let splash = WebviewWindowBuilder::new(
                app,
                "splash",
                WebviewUrl::App("splash.html".into()),
            )
            .title(APP_SHORT_TITLE)
            .inner_size(640.0, 380.0)
            .resizable(false)
            .decorations(false)
            .always_on_top(true)
            .center()
            .visible(true)
            .on_navigation(|url| is_allowed_webview_url(url))
            .on_new_window(|_url, _features| NewWindowResponse::Deny)
            .build()?;
            let _ = splash.set_focus();

            update_splash_status(app.handle(), "Warming VirtualDJ library cache…", 55);
            warm_vdj_library_cache();

            // 2. Build hidden main window with injected media base URL & external link guards
            let media_init_script = format!(
                "window.__REMIX_SOUP_MEDIA_BASE__ = {};",
                serde_json::to_string(&media_base).unwrap()
            );
            let nav_handle = app.handle().clone();
            let nw_handle = app.handle().clone();
            let _main = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App("index.html".into()),
            )
            .title(APP_TITLE)
            .inner_size(1520.0, 940.0)
            .min_inner_size(1120.0, 700.0)
            .visible(false)
            .initialization_script(&media_init_script)
            .on_navigation(move |url| {
                if is_allowed_webview_url(url) {
                    true
                } else {
                    if matches!(url.scheme(), "http" | "https") {
                        let _ = nav_handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    false
                }
            })
            .on_new_window(move |url, _features| {
                if matches!(url.scheme(), "http" | "https") {
                    let _ = nw_handle.opener().open_url(url.as_str(), None::<&str>);
                }
                NewWindowResponse::Deny
            })
            .build()?;

            update_splash_status(app.handle(), "Loading Remix Soup studio workspace…", 82);

            // Safety fallback reveal if the frontend takes unexpectedly long to call app_ready
            let fallback_app = app.handle().clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(2800));
                reveal_main_window(&fallback_app);
            });

            // 3. System tray icon (Show / Check for Updates… / Quit)
            let show_item = MenuItem::with_id(app, "show", "Show Remix Soup", true, None::<&str>)?;
            let check_item =
                MenuItem::with_id(app, "check_updates", "Check for Updates…", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &check_item, &sep, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("app-tray")
                .menu(&menu)
                .tooltip(APP_SHORT_TITLE)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show_main_window(app),
                    "check_updates" => {
                        show_main_window(app);
                        let _ = app.emit("app://check-updates", ());
                    }
                    "quit" => {
                        let main_revealed = app
                            .state::<AppShellState>()
                            .main_revealed
                            .load(Ordering::SeqCst);
                        if main_revealed {
                            if let Some(win) = app.get_webview_window("main") {
                                show_main_window(app);
                                let _ = win.emit("app://close-requested", ());
                                return;
                            }
                        }
                        app.state::<AppShellState>()
                            .allow_close
                            .store(true, Ordering::SeqCst);
                        perform_exit_cleanup(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                WindowEvent::Resized(_) => {
                    if let Ok(is_fs) = window.is_fullscreen() {
                        let shell = window.app_handle().state::<AppShellState>();
                        let prev = shell.last_fullscreen.swap(is_fs, Ordering::SeqCst);
                        if prev != is_fs {
                            let _ = window.emit("window:fullscreenChanged", is_fs);
                        }
                    }
                }
                WindowEvent::CloseRequested { api, .. } => {
                    let app_handle = window.app_handle();
                    let shell = app_handle.state::<AppShellState>();
                    if shell.allow_close.load(Ordering::SeqCst)
                        || !shell.main_revealed.load(Ordering::SeqCst)
                    {
                        // Quit-on-close: clean up background workers and persist geometry
                        perform_exit_cleanup(app_handle);
                    } else {
                        api.prevent_close();
                        let _ = window.emit("app://close-requested", ());
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_ready,
            get_app_version,
            set_window_theme,
            open_external_url,
            check_for_update,
            install_update,
            window_get_fullscreen,
            window_toggle_fullscreen,
            window_minimize,
            window_close,
            window_confirm_close,
            open_vdj_edit_dialog,
            read_text_file,
            pick_save_vdj_edit_path,
            save_vdj_edit_dialog,
            write_text_file,
            pick_media,
            stat_file,
            list_vdj_library_edits,
            delete_vdj_edit_file,
            rename_vdj_edit_file,
            lookup_vdj_track_meta,
            lookup_vdj_lyrics,
            save_lrc_file,
            sync_lyrics_to_extra_db,
            search_vdj_songs,
            sync_all_pending_lyric_drafts,
            count_pending_lyric_drafts,
            search_online_lyrics,
            ai_lyrics_get_status,
            ai_lyrics_download_engine,
            ai_lyrics_download_model,
            ai_lyrics_transcribe_track,
            ai_lyrics_cancel,
            batch_populate_lyrics,
            batch_populate_lyrics_cancel,
            list_installed_video_fx,
            cache_get_summary,
            cache_inspect,
            cache_request,
            cache_set_quality,
            cache_cancel,
            cache_clear,
            stems_get_all,
            stems_prepare,
            stems_pick_and_link,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Remix Soup");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_local_tauri_urls() {
        assert!(is_allowed_webview_url(
            &Url::parse("tauri://localhost/index.html").unwrap()
        ));
        assert!(is_allowed_webview_url(
            &Url::parse("http://tauri.localhost/index.html").unwrap()
        ));
        assert!(is_allowed_webview_url(
            &Url::parse("https://tauri.localhost/").unwrap()
        ));
        assert!(is_allowed_webview_url(&Url::parse("about:blank").unwrap()));
        assert!(!is_allowed_webview_url(
            &Url::parse("https://example.com").unwrap()
        ));
        assert!(!is_allowed_webview_url(
            &Url::parse("javascript:alert(1)").unwrap()
        ));
    }

    #[test]
    fn compares_semver_tags() {
        let v15 = parse_semver_tag("v1.0.15").unwrap();
        let v16 = parse_semver_tag("1.0.16").unwrap();
        assert!(v16 > v15);
        assert!(parse_semver_tag("invalid").is_none());
    }

    #[test]
    fn extracts_filename_from_release_url() {
        let url =
            "https://github.com/djsoup/remix-soup/releases/download/v1.0.16/Remix-Soup-Setup-v1.0.16.exe";
        assert_eq!(
            extract_filename_from_url(url).as_deref(),
            Some("Remix-Soup-Setup-v1.0.16.exe")
        );
    }

    #[test]
    fn rewrites_manifest_platform_url_in_place() {
        let mut manifest = serde_json::json!({
            "version": "1.0.16",
            "platforms": {
                "windows-x86_64-nsis": {
                    "signature": "abc",
                    "url": "https://github.com/djsoup/remix-soup/releases/download/v1.0.16/Remix-Soup-Setup-v1.0.16.exe"
                },
                "windows-x86_64": {
                    "signature": "abc",
                    "url": "https://github.com/djsoup/remix-soup/releases/download/v1.0.16/Remix-Soup-Setup-v1.0.16.exe"
                }
            }
        });
        let keys = &["windows-x86_64-nsis", "windows-x86_64"];
        let (key, fname) = find_manifest_platform(&manifest, keys).unwrap();
        assert_eq!(key, "windows-x86_64-nsis");
        assert_eq!(fname, "Remix-Soup-Setup-v1.0.16.exe");

        let presigned = "https://objects.githubusercontent.com/signed-token";
        rewrite_manifest_platform_urls(&mut manifest, keys, presigned).unwrap();
        assert_eq!(
            manifest["platforms"]["windows-x86_64-nsis"]["url"].as_str(),
            Some(presigned)
        );
        assert_eq!(
            manifest["platforms"]["windows-x86_64"]["url"].as_str(),
            Some(presigned)
        );
    }

    #[test]
    fn rejects_non_https_updater_asset_urls() {
        let mut manifest = serde_json::json!({
            "version": "1.0.16",
            "platforms": {
                "windows-x86_64": {
                    "signature": "abc",
                    "url": "https://github.com/djsoup/remix-soup/releases/download/v1.0.16/Remix-Soup-Setup-v1.0.16.exe"
                }
            }
        });
        let err = rewrite_manifest_platform_urls(
            &mut manifest,
            &["windows-x86_64"],
            "http://objects.githubusercontent.com/insecure",
        );
        assert!(err.is_err());
    }

    #[test]
    fn validates_vdjedit_paths_only() {
        assert!(validate_vdjedit_path("D:\\Edits\\Mix.vdjedit").is_ok());
        assert!(validate_vdjedit_path("/tmp/demo.VDJEDIT").is_ok());
        assert!(validate_vdjedit_path("   ").is_err());
        assert!(validate_vdjedit_path("C:\\Windows\\System32\\cmd.exe").is_err());
        assert!(validate_vdjedit_path("/etc/passwd").is_err());
    }

    #[test]
    fn validates_github_api_asset_url() {
        assert!(validate_github_api_asset_url(
            "https://api.github.com/repos/djsoup/remix-soup/releases/assets/123"
        )
        .is_ok());
        assert!(validate_github_api_asset_url(
            "http://api.github.com/repos/djsoup/remix-soup/releases/assets/123"
        )
        .is_err());
        assert!(validate_github_api_asset_url(
            "https://evil.example/repos/djsoup/remix-soup/releases/assets/123"
        )
        .is_err());
    }

    #[test]
    fn serve_manifest_once_requires_token() {
        let body = r#"{"version":"1.0.99"}"#.to_string();
        let url = serve_manifest_once(body.clone()).unwrap();
        let host = format!(
            "{}:{}",
            url.host_str().unwrap(),
            url.port_or_known_default().unwrap()
        );
        let send = |path: &str| -> String {
            let mut s = std::net::TcpStream::connect(&host).unwrap();
            let req = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n");
            s.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            s.read_to_string(&mut resp).unwrap();
            resp
        };

        let bad = send("/latest.json");
        assert!(bad.starts_with("HTTP/1.1 403 Forbidden"));

        let good = send(url.path());
        assert!(good.starts_with("HTTP/1.1 200 OK"));
        assert!(good.ends_with(&body));
    }
}
