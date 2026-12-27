use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::STANDARD_NO_PAD;
use base64::Engine;
use regex::Regex;
use rusqlite::{params, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};

use crate::paths::{
    app_data_dir, configure_hidden_command, drive_tag_for_path, local_backup_timestamp,
    normalize_path_str, write_text_file_atomic,
};
use crate::vdj_database::{
    clear_karaoke_flag_in_vdj_databases, discover_vdj_database_paths, lookup_vdj_track_meta,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VdjRawLyricsResult {
    pub source: String,
    pub raw_text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_sig: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub db_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending_sync: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncLyricsToVdjResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra_db_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backup_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_sig: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub word_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub removed_sidecar_lrc_count: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchSyncDraftsResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub synced_count: usize,
    pub skipped_no_sig_count: usize,
    pub failed_count: usize,
    pub message: String,
    pub backup_paths: Vec<String>,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DraftMeta {
    #[serde(skip_serializing_if = "Option::is_none")]
    audio_sig: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    edit_file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    artist: Option<String>,
    saved_at_ms: u128,
}

#[derive(Debug, Clone, Default)]
pub struct LyricsStatusIndex {
    pub extra_db_lids: HashMap<Vec<u8>, bool>,
    pub draft_stems: HashSet<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LookupLyricsArgs {
    pub file_path: Option<String>,
    pub audio_sig: Option<String>,
    pub edit_file_path: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncLyricsArgs {
    pub file_path: Option<String>,
    pub edit_file_path: Option<String>,
    pub audio_sig: Option<String>,
    pub existing_db_path: Option<String>,
    pub vdj_words_text: String,
    #[serde(default)]
    pub draft_only: bool,
}

fn file_mtime_ms(path: &Path) -> u128 {
    fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn replace_ext_with_lrc(raw: &str) -> Option<PathBuf> {
    let clean = raw.trim();
    if clean.is_empty() {
        return None;
    }
    let p = Path::new(clean);
    p.extension()?;
    let next = p.with_extension("lrc");
    if next.to_string_lossy() == clean {
        None
    } else {
        Some(next)
    }
}

fn encode_sqlite_file_uri(path: &str) -> String {
    let slashes = path.replace('\\', "/");
    let stripped = slashes.trim_start_matches('/');
    let mut encoded = String::with_capacity(stripped.len() + 16);
    for b in stripped.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' | b':' => {
                encoded.push(b as char);
            }
            _ => encoded.push_str(&format!("%{b:02X}")),
        }
    }
    format!("file:///{encoded}?mode=ro&immutable=1")
}

pub fn discover_vdj_extra_db_paths(prefer_drive: Option<&str>) -> Vec<String> {
    let db_paths = discover_vdj_database_paths(false);
    let mut seen = HashSet::new();
    let mut list = Vec::new();
    for db_xml in db_paths {
        if let Some(parent) = Path::new(&db_xml).parent() {
            let extra = parent.join("extra.db");
            if extra.is_file() {
                let norm = normalize_path_str(&extra.to_string_lossy());
                if seen.insert(norm.to_lowercase()) {
                    list.push(norm);
                }
            }
        }
    }
    if let Some(drive) = prefer_drive {
        let drive_lower = drive.to_lowercase();
        list.sort_by_key(|p| {
            if p.to_lowercase().starts_with(&drive_lower) {
                0
            } else {
                1
            }
        });
    }
    list
}

/// Decodes VirtualDJ's URL-safe Base64 `AudioSig` into the 18-byte `lid` BLOB key in `extra.db`.
pub fn decode_vdj_audio_sig_to_lid(audio_sig: &str) -> Option<Vec<u8>> {
    let trimmed = audio_sig.trim();
    if trimmed.len() < 16 {
        return None;
    }
    let normalized = trimmed
        .replace('-', "+")
        .replace('_', "/")
        .trim_end_matches('=')
        .to_string();
    // Convert back to standard-no-pad if needed; handle URL-safe replacements via STANDARD_NO_PAD
    let decoded = STANDARD_NO_PAD.decode(normalized.as_bytes()).ok()?;
    if decoded.len() >= 12 {
        Some(decoded)
    } else {
        None
    }
}

fn query_lyrics_from_extra_db(extra_db_path: &str, lid: &[u8]) -> Option<String> {
    let uri = encode_sqlite_file_uri(extra_db_path);
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY
        | OpenFlags::SQLITE_OPEN_URI
        | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(&uri, flags).ok()?;
    let mut stmt = conn
        .prepare("SELECT xml FROM lyrics WHERE lid = ?1 LIMIT 1")
        .ok()?;
    let xml: Option<String> = stmt.query_row(params![lid], |row| row.get(0)).ok();
    xml.filter(|s| !s.trim().is_empty())
}

pub fn draft_stem_for_key(key_seed: &str) -> String {
    let mut hasher = Sha1::new();
    hasher.update(key_seed.to_lowercase().as_bytes());
    let hex_str = hex::encode(hasher.finalize());
    hex_str[..20].to_string()
}

pub fn draft_file_path_for_key(key_seed: &str) -> PathBuf {
    let dir = app_data_dir().join("lyric-drafts");
    let _ = fs::create_dir_all(&dir);
    dir.join(format!("{}.vdjlyrics.txt", draft_stem_for_key(key_seed)))
}

fn draft_meta_path_for_key(key_seed: &str) -> PathBuf {
    let dir = app_data_dir().join("lyric-drafts");
    let _ = fs::create_dir_all(&dir);
    dir.join(format!("{}.meta.json", draft_stem_for_key(key_seed)))
}

fn resolve_draft_key(audio_sig: &str, file_path: &str, edit_file_path: &str) -> Option<String> {
    if !audio_sig.trim().is_empty() {
        return Some(format!("sig:{}", audio_sig.trim()));
    }
    if !edit_file_path.trim().is_empty() {
        return Some(format!("edit:{}", normalize_path_str(edit_file_path)));
    }
    if !file_path.trim().is_empty() {
        return Some(format!("src:{}", normalize_path_str(file_path)));
    }
    None
}

fn save_pending_lyric_draft(
    audio_sig: &str,
    file_path: &str,
    edit_file_path: &str,
    vdj_words_text: &str,
) -> Result<(), String> {
    if vdj_words_text.trim().is_empty() {
        return Err("No lyric words to save as draft.".to_string());
    }
    let payload = if vdj_words_text.trim_start().starts_with("#CUSTOM") {
        vdj_words_text.to_string()
    } else {
        format!("#CUSTOM\n{}\n", vdj_words_text.trim())
    };
    let key = resolve_draft_key(audio_sig, file_path, edit_file_path)
        .ok_or_else(|| "Could not determine a unique key for this lyric draft.".to_string())?;
    write_text_file_atomic(&draft_file_path_for_key(&key), &payload)?;
    let saved_at_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let meta = DraftMeta {
        audio_sig: (!audio_sig.trim().is_empty()).then(|| audio_sig.trim().to_string()),
        file_path: (!file_path.trim().is_empty()).then(|| normalize_path_str(file_path)),
        edit_file_path: (!edit_file_path.trim().is_empty()).then(|| normalize_path_str(edit_file_path)),
        title: None,
        artist: None,
        saved_at_ms,
    };
    let json = serde_json::to_string(&meta).map_err(|e| format!("Failed to serialize draft metadata: {e}"))?;
    write_text_file_atomic(&draft_meta_path_for_key(&key), &json)?;
    Ok(())
}

fn extract_drive_prefix(path: &str) -> Option<&str> {
    let b = path.as_bytes();
    if b.len() >= 3
        && b[0].is_ascii_alphabetic()
        && b[1] == b':'
        && (b[2] == b'\\' || b[2] == b'/')
    {
        Some(&path[..3])
    } else if b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' {
        Some(&path[..2])
    } else {
        None
    }
}

fn draft_save_error(
    err: String,
    audio_sig: &str,
    extra_db_path: Option<String>,
) -> SyncLyricsToVdjResult {
    SyncLyricsToVdjResult {
        ok: false,
        reason: Some("error".to_string()),
        message: format!("Could not save pending lyric draft: {err}"),
        extra_db_path,
        backup_path: None,
        audio_sig: (!audio_sig.is_empty()).then(|| audio_sig.to_string()),
        word_count: None,
        removed_sidecar_lrc_count: None,
    }
}

fn clear_pending_lyric_drafts(audio_sig: &str, file_path: &str, edit_file_path: &str) {
    let keys = [
        (!audio_sig.trim().is_empty()).then(|| format!("sig:{}", audio_sig.trim())),
        (!edit_file_path.trim().is_empty())
            .then(|| format!("edit:{}", normalize_path_str(edit_file_path))),
        (!file_path.trim().is_empty()).then(|| format!("src:{}", normalize_path_str(file_path))),
    ];
    for key in keys.into_iter().flatten() {
        let p = draft_file_path_for_key(&key);
        if p.exists() {
            let _ = fs::remove_file(p);
        }
        let mp = draft_meta_path_for_key(&key);
        if mp.exists() {
            let _ = fs::remove_file(mp);
        }
    }
}

pub fn build_lyrics_status_index() -> LyricsStatusIndex {
    let mut index = LyricsStatusIndex::default();

    for extra_db_path in discover_vdj_extra_db_paths(None) {
        let uri = encode_sqlite_file_uri(&extra_db_path);
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY
            | OpenFlags::SQLITE_OPEN_URI
            | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let Ok(conn) = Connection::open_with_flags(&uri, flags) else {
            continue;
        };
        let Ok(mut stmt) = conn.prepare("SELECT lid, substr(xml, 1, 16) FROM lyrics") else {
            continue;
        };
        let Ok(rows) = stmt.query_map(params![], |row| {
            let lid: Vec<u8> = row.get(0)?;
            let head: Option<String> = row.get(1)?;
            Ok((lid, head))
        }) else {
            continue;
        };
        for row in rows.flatten() {
            let (lid, head_opt) = row;
            let Some(head) = head_opt else {
                continue;
            };
            let trimmed = head.trim_start();
            if trimmed.is_empty() {
                continue;
            }
            let is_custom = trimmed.starts_with("#CUSTOM");
            index
                .extra_db_lids
                .entry(lid)
                .and_modify(|prev| *prev = *prev || is_custom)
                .or_insert(is_custom);
        }
    }

    let draft_dir = app_data_dir().join("lyric-drafts");
    if let Ok(entries) = fs::read_dir(&draft_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if let Some(stem) = name.strip_suffix(".vdjlyrics.txt") {
                index.draft_stems.insert(stem.to_string());
            }
        }
    }

    index
}

pub fn classify_song_lyrics_status(
    index: &LyricsStatusIndex,
    audio_sig: Option<&str>,
    file_path: &str,
) -> &'static str {
    if let Some(sig) = audio_sig.map(str::trim).filter(|s| !s.is_empty()) {
        if index.draft_stems.contains(&draft_stem_for_key(&format!("sig:{sig}"))) {
            return "draft";
        }
    }
    if !file_path.trim().is_empty() {
        let norm = normalize_path_str(file_path);
        if index.draft_stems.contains(&draft_stem_for_key(&format!("src:{norm}"))) {
            return "draft";
        }
    }
    if let Some(sig) = audio_sig.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(lid) = decode_vdj_audio_sig_to_lid(sig) {
            return match index.extra_db_lids.get(&lid) {
                Some(true) => "custom",
                Some(false) => "vdj",
                None => "missing",
            };
        }
    }
    "no-sig"
}

pub fn count_pending_lyric_drafts() -> usize {
    let draft_dir = app_data_dir().join("lyric-drafts");
    let Ok(entries) = fs::read_dir(&draft_dir) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().ends_with(".vdjlyrics.txt"))
        .count()
}

fn remove_remix_soup_sidecar_lrc_files(paths_to_check: &[&str]) -> usize {
    let mut removed = 0usize;
    let mut seen = HashSet::new();
    let marker_re = Regex::new(r"(?i)\[by:(Blood|Remix) Soup\]").unwrap();
    for raw in paths_to_check {
        let Some(lrc_path) = replace_ext_with_lrc(raw) else {
            continue;
        };
        let key = lrc_path.to_string_lossy().to_lowercase();
        if !seen.insert(key) || !lrc_path.is_file() {
            continue;
        }
        if let Ok(text) = fs::read_to_string(&lrc_path) {
            let head: String = text.chars().take(300).collect();
            if marker_re.is_match(&head) && fs::remove_file(&lrc_path).is_ok() {
                removed += 1;
            }
        }
    }
    removed
}

fn resolve_audio_sig(file_path: &str, initial_sig: &str) -> String {
    if !initial_sig.trim().is_empty() {
        return initial_sig.trim().to_string();
    }
    if file_path.trim().is_empty() {
        return String::new();
    }
    if let Some(meta) = lookup_vdj_track_meta(file_path) {
        if let Some(sig) = meta.audio_sig.filter(|s| !s.is_empty()) {
            return sig;
        }
        if let Some(raw_xml) = meta.raw_song_xml {
            let re = Regex::new(r#"(?i)\bAudioSig="([^"]+)""#).unwrap();
            if let Some(caps) = re.captures(&raw_xml) {
                return caps[1].to_string();
            }
        }
    }
    String::new()
}

pub fn lookup_vdj_lyrics(args: LookupLyricsArgs) -> Option<VdjRawLyricsResult> {
    let file_path = args.file_path.unwrap_or_default().trim().to_string();
    let edit_file_path = args.edit_file_path.unwrap_or_default().trim().to_string();
    let audio_sig = resolve_audio_sig(&file_path, args.audio_sig.as_deref().unwrap_or(""));

    // 1. Check private AppData pending draft
    let mut draft_candidate: Option<(String, String, u128)> = None;
    let draft_keys = [
        (!audio_sig.is_empty()).then(|| format!("sig:{audio_sig}")),
        (!edit_file_path.is_empty())
            .then(|| format!("edit:{}", normalize_path_str(&edit_file_path))),
        (!file_path.is_empty()).then(|| format!("src:{}", normalize_path_str(&file_path))),
    ];
    for key in draft_keys.into_iter().flatten() {
        let dp = draft_file_path_for_key(&key);
        if dp.is_file() {
            if let Ok(raw) = fs::read_to_string(&dp) {
                if !raw.trim().is_empty() {
                    draft_candidate = Some((raw, dp.to_string_lossy().to_string(), file_mtime_ms(&dp)));
                    break;
                }
            }
        }
    }

    // 2. Check VirtualDJ extra.db read-only
    let mut extra_db_candidate: Option<(String, String, u128)> = None;
    if !audio_sig.is_empty() {
        if let Some(lid) = decode_vdj_audio_sig_to_lid(&audio_sig) {
            let prefer_drive = extract_drive_prefix(&file_path);
            for extra_path in discover_vdj_extra_db_paths(prefer_drive) {
                if let Some(xml) = query_lyrics_from_extra_db(&extra_path, &lid) {
                    let mt = file_mtime_ms(Path::new(&extra_path));
                    extra_db_candidate = Some((xml, extra_path, mt));
                    break;
                }
            }
        }
    }

    // 3. Check sidecar .lrc file
    let mut lrc_candidate: Option<(String, String, u128)> = None;
    let mut lrc_seen = HashSet::new();
    for raw in [&edit_file_path, &file_path] {
        if let Some(lp) = replace_ext_with_lrc(raw) {
            let key = lp.to_string_lossy().to_lowercase();
            if lrc_seen.insert(key) && lp.is_file() {
                if let Ok(text) = fs::read_to_string(&lp) {
                    if !text.trim().is_empty() {
                        lrc_candidate = Some((text, lp.to_string_lossy().to_string(), file_mtime_ms(&lp)));
                        break;
                    }
                }
            }
        }
    }

    // Priority: AppData pending draft > .lrc (if strictly newer than extra.db) > extra.db
    if let Some((raw, dp, d_mt)) = draft_candidate {
        let e_mt = extra_db_candidate.as_ref().map(|x| x.2).unwrap_or(0);
        if extra_db_candidate.is_none() || d_mt > e_mt + 1000 {
            return Some(VdjRawLyricsResult {
                source: "edited".to_string(),
                raw_text: raw,
                audio_sig: (!audio_sig.is_empty()).then_some(audio_sig),
                db_path: extra_db_candidate.map(|x| x.1).or(Some(dp)),
                pending_sync: Some(true),
            });
        }
    }

    if let Some((raw, lp, l_mt)) = lrc_candidate {
        let e_mt = extra_db_candidate.as_ref().map(|x| x.2).unwrap_or(0);
        if extra_db_candidate.is_none() || l_mt > e_mt + 1500 {
            let pending = Regex::new(r"(?i)\[by:(Blood|Remix) Soup\]").unwrap().is_match(&raw);
            return Some(VdjRawLyricsResult {
                source: "lrc-file".to_string(),
                raw_text: raw,
                audio_sig: (!audio_sig.is_empty()).then_some(audio_sig),
                db_path: Some(lp),
                pending_sync: Some(pending),
            });
        }
    }

    if let Some((raw, ep, _)) = extra_db_candidate {
        return Some(VdjRawLyricsResult {
            source: "vdj-extra-db".to_string(),
            raw_text: raw,
            audio_sig: Some(audio_sig),
            db_path: Some(ep),
            pending_sync: None,
        });
    }

    None
}

pub fn is_virtual_dj_running() -> bool {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("tasklist");
        cmd.args(["/FO", "CSV", "/NH"]);
        configure_hidden_command(&mut cmd);
        let Ok(out) = cmd.output() else {
            return false;
        };
        if !out.status.success() {
            return false;
        }
        let text = String::from_utf8_lossy(&out.stdout);
        let re = Regex::new(r#"(?im)^"(?:virtualdj|virtualdj8|virtualdj_pro|virtualdj_home)\.exe""#)
            .unwrap();
        re.is_match(&text)
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = configure_hidden_command;
        Command::new("pgrep")
            .args(["-ix", "virtualdj"])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
}

fn create_extra_db_backup(extra_db_path: &str) -> Result<String, String> {
    let backup_dir = app_data_dir().join("extra-db-backups");
    fs::create_dir_all(&backup_dir).map_err(|e| e.to_string())?;
    let prefix = format!("{}_extra_", drive_tag_for_path(extra_db_path));
    let stamp = local_backup_timestamp();
    let backup_path = backup_dir.join(format!("{prefix}{stamp}.db.bak"));
    fs::copy(extra_db_path, &backup_path).map_err(|e| e.to_string())?;

    if let Ok(entries) = fs::read_dir(&backup_dir) {
        let mut files: Vec<String> = entries
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|f| f.starts_with(&prefix) && f.ends_with(".db.bak"))
            .collect();
        files.sort();
        files.reverse();
        for old in files.into_iter().skip(10) {
            let _ = fs::remove_file(backup_dir.join(old));
        }
    }

    Ok(backup_path.to_string_lossy().to_string())
}

pub fn sync_lyrics_to_vdj_extra_db(args: SyncLyricsArgs) -> SyncLyricsToVdjResult {
    let vdj_words_text = args.vdj_words_text.trim().to_string();
    if vdj_words_text.is_empty() {
        return SyncLyricsToVdjResult {
            ok: false,
            reason: Some("empty".to_string()),
            message: "No lyric words to sync to VirtualDJ.".to_string(),
            extra_db_path: None,
            backup_path: None,
            audio_sig: None,
            word_count: None,
            removed_sidecar_lrc_count: None,
        };
    }

    let file_path = args.file_path.unwrap_or_default().trim().to_string();
    let edit_file_path = args.edit_file_path.unwrap_or_default().trim().to_string();
    let audio_sig = resolve_audio_sig(&file_path, args.audio_sig.as_deref().unwrap_or(""));

    if args.draft_only {
        if let Err(err) = save_pending_lyric_draft(&audio_sig, &file_path, &edit_file_path, &vdj_words_text) {
            return draft_save_error(err, &audio_sig, None);
        }
        let word_count = vdj_words_text
            .lines()
            .filter(|l| l.trim().starts_with('['))
            .count();
        return SyncLyricsToVdjResult {
            ok: true,
            reason: Some("draft-saved".to_string()),
            message: format!("Saved {word_count} lyric words as pending draft"),
            extra_db_path: None,
            backup_path: None,
            audio_sig: (!audio_sig.is_empty()).then_some(audio_sig),
            word_count: Some(word_count),
            removed_sidecar_lrc_count: None,
        };
    }

    if is_virtual_dj_running() {
        if let Err(err) = save_pending_lyric_draft(&audio_sig, &file_path, &edit_file_path, &vdj_words_text) {
            return draft_save_error(err, &audio_sig, None);
        }
        return SyncLyricsToVdjResult {
            ok: false,
            reason: Some("vdj-running".to_string()),
            message: "Saved draft in Blood Soup — close VirtualDJ first so extra.db is not locked, then click Sync to VDJ.".to_string(),
            extra_db_path: None,
            backup_path: None,
            audio_sig: (!audio_sig.is_empty()).then_some(audio_sig),
            word_count: None,
            removed_sidecar_lrc_count: None,
        };
    }

    let Some(lid) = (!audio_sig.is_empty())
        .then(|| decode_vdj_audio_sig_to_lid(&audio_sig))
        .flatten()
    else {
        if let Err(err) = save_pending_lyric_draft(&audio_sig, &file_path, &edit_file_path, &vdj_words_text) {
            return draft_save_error(err, &audio_sig, None);
        }
        return SyncLyricsToVdjResult {
            ok: false,
            reason: Some("no-audiosig".to_string()),
            message: "This track has no VirtualDJ AudioSig fingerprint yet. Analyze it in VirtualDJ once, then sync lyrics.".to_string(),
            extra_db_path: None,
            backup_path: None,
            audio_sig: None,
            word_count: None,
            removed_sidecar_lrc_count: None,
        };
    };

    let prefer_drive = extract_drive_prefix(&file_path);
    let extra_dbs = discover_vdj_extra_db_paths(prefer_drive);

    let mut target_db_path: Option<String> = None;
    if let Some(ref existing) = args.existing_db_path {
        let norm_existing = normalize_path_str(existing);
        if extra_dbs
            .iter()
            .any(|cand| cand.eq_ignore_ascii_case(&norm_existing))
            && Path::new(&norm_existing).is_file()
        {
            target_db_path = Some(norm_existing);
        }
    }
    if target_db_path.is_none() {
        for cand in &extra_dbs {
            if query_lyrics_from_extra_db(cand, &lid).is_some() {
                target_db_path = Some(cand.clone());
                break;
            }
        }
    }
    if target_db_path.is_none() {
        target_db_path = extra_dbs.first().cloned();
    }

    let Some(target_db_path) = target_db_path.filter(|p| Path::new(p).is_file()) else {
        if let Err(err) = save_pending_lyric_draft(&audio_sig, &file_path, &edit_file_path, &vdj_words_text) {
            return draft_save_error(err, &audio_sig, None);
        }
        return SyncLyricsToVdjResult {
            ok: false,
            reason: Some("no-db".to_string()),
            message: "Could not locate a VirtualDJ extra.db database on your drives.".to_string(),
            extra_db_path: None,
            backup_path: None,
            audio_sig: Some(audio_sig),
            word_count: None,
            removed_sidecar_lrc_count: None,
        };
    };

    for suffix in ["-journal", "-wal"] {
        let side = format!("{target_db_path}{suffix}");
        if let Ok(st) = fs::metadata(&side) {
            if st.len() > 0 {
                if let Err(err) = save_pending_lyric_draft(&audio_sig, &file_path, &edit_file_path, &vdj_words_text) {
                    return draft_save_error(err, &audio_sig, Some(target_db_path));
                }
                return SyncLyricsToVdjResult {
                    ok: false,
                    reason: Some("db-busy".to_string()),
                    message: format!("VirtualDJ extra.db has an active {suffix} file. Open & close VirtualDJ cleanly before syncing."),
                    extra_db_path: Some(target_db_path),
                    backup_path: None,
                    audio_sig: Some(audio_sig),
                    word_count: None,
                    removed_sidecar_lrc_count: None,
                };
            }
        }
    }

    let backup_path = match create_extra_db_backup(&target_db_path) {
        Ok(bp) => bp,
        Err(err) => {
            return SyncLyricsToVdjResult {
                ok: false,
                reason: Some("error".to_string()),
                message: format!("Could not create extra.db safety backup: {err}"),
                extra_db_path: Some(target_db_path),
                backup_path: None,
                audio_sig: Some(audio_sig),
                word_count: None,
                removed_sidecar_lrc_count: None,
            };
        }
    };

    let payload = if vdj_words_text.starts_with("#CUSTOM") {
        format!("{vdj_words_text}\n")
    } else {
        format!("#CUSTOM\n{vdj_words_text}\n")
    };

    let write_res = (|| -> Result<(), String> {
        let conn = Connection::open(&target_db_path).map_err(|e| e.to_string())?;
        conn.busy_timeout(Duration::from_secs(3))
            .map_err(|e| e.to_string())?;
        conn.execute_batch("BEGIN IMMEDIATE;")
            .map_err(|e| e.to_string())?;
        let exec_res = conn.execute(
            "INSERT OR REPLACE INTO lyrics (lid, xml) VALUES (?1, ?2)",
            params![lid, payload],
        );
        match exec_res {
            Ok(_) => {
                conn.execute_batch("COMMIT;").map_err(|e| e.to_string())?;
                Ok(())
            }
            Err(err) => {
                let _ = conn.execute_batch("ROLLBACK;");
                Err(err.to_string())
            }
        }
    })();

    if let Err(err) = write_res {
        return SyncLyricsToVdjResult {
            ok: false,
            reason: Some("error".to_string()),
            message: format!("Failed to write extra.db (backup preserved): {err}"),
            extra_db_path: Some(target_db_path),
            backup_path: Some(backup_path),
            audio_sig: Some(audio_sig),
            word_count: None,
            removed_sidecar_lrc_count: None,
        };
    }

    clear_pending_lyric_drafts(&audio_sig, &file_path, &edit_file_path);
    let removed = remove_remix_soup_sidecar_lrc_files(&[&edit_file_path, &file_path]);
    let _ = clear_karaoke_flag_in_vdj_databases(&[
        (!edit_file_path.is_empty()).then_some(edit_file_path.as_str()),
        (!file_path.is_empty()).then_some(file_path.as_str()),
    ]);

    let word_count = vdj_words_text
        .lines()
        .filter(|l| l.trim().starts_with('['))
        .count();

    SyncLyricsToVdjResult {
        ok: true,
        reason: None,
        message: format!("Synced {word_count} lyric words to VirtualDJ extra.db"),
        extra_db_path: Some(target_db_path),
        backup_path: Some(backup_path),
        audio_sig: Some(audio_sig),
        word_count: Some(word_count),
        removed_sidecar_lrc_count: Some(removed),
    }
}

pub fn sync_all_pending_lyric_drafts() -> BatchSyncDraftsResult {
    if is_virtual_dj_running() {
        return BatchSyncDraftsResult {
            ok: false,
            reason: Some("vdj-running".to_string()),
            synced_count: 0,
            skipped_no_sig_count: 0,
            failed_count: 0,
            message: "VirtualDJ is running — close VirtualDJ first so extra.db is not locked, then click Sync All Drafts.".to_string(),
            backup_paths: Vec::new(),
        };
    }

    let extra_dbs = discover_vdj_extra_db_paths(None);
    if extra_dbs.is_empty() {
        return BatchSyncDraftsResult {
            ok: false,
            reason: Some("no-db".to_string()),
            synced_count: 0,
            skipped_no_sig_count: 0,
            failed_count: 0,
            message: "Could not locate any VirtualDJ extra.db database on your drives.".to_string(),
            backup_paths: Vec::new(),
        };
    }

    let draft_dir = app_data_dir().join("lyric-drafts");
    let Ok(entries) = fs::read_dir(&draft_dir) else {
        return BatchSyncDraftsResult {
            ok: true,
            reason: None,
            synced_count: 0,
            skipped_no_sig_count: 0,
            failed_count: 0,
            message: "No pending lyric drafts to sync.".to_string(),
            backup_paths: Vec::new(),
        };
    };

    struct PendingDraftItem {
        txt_path: PathBuf,
        meta_path: PathBuf,
        file_path: String,
        edit_file_path: String,
        lid: Vec<u8>,
        payload: String,
    }

    let mut grouped: HashMap<String, Vec<PendingDraftItem>> = HashMap::new();
    let mut skipped_no_sig = 0usize;
    let mut failed = 0usize;

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(stem) = name.strip_suffix(".vdjlyrics.txt") else {
            continue;
        };
        let txt_path = entry.path();
        let meta_path = draft_dir.join(format!("{stem}.meta.json"));

        let Ok(raw_text) = fs::read_to_string(&txt_path) else {
            failed += 1;
            continue;
        };
        let trimmed = raw_text.trim();
        if trimmed.is_empty() {
            let _ = fs::remove_file(&txt_path);
            let _ = fs::remove_file(&meta_path);
            continue;
        }

        let meta_opt: Option<DraftMeta> = fs::read_to_string(&meta_path)
            .ok()
            .and_then(|s| serde_json::from_str::<DraftMeta>(&s).ok());
        let Some(meta) = meta_opt else {
            skipped_no_sig += 1;
            continue;
        };

        let file_path = meta.file_path.clone().unwrap_or_default();
        let edit_file_path = meta.edit_file_path.clone().unwrap_or_default();
        let audio_sig = resolve_audio_sig(&file_path, meta.audio_sig.as_deref().unwrap_or(""));
        let Some(lid) = (!audio_sig.is_empty())
            .then(|| decode_vdj_audio_sig_to_lid(&audio_sig))
            .flatten()
        else {
            skipped_no_sig += 1;
            continue;
        };

        let prefer_drive = extract_drive_prefix(&file_path);

        let mut target_db = None;
        for cand in &extra_dbs {
            if query_lyrics_from_extra_db(cand, &lid).is_some() {
                target_db = Some(cand.clone());
                break;
            }
        }
        if target_db.is_none() {
            if let Some(drive) = prefer_drive {
                let d_low = drive.to_lowercase();
                target_db = extra_dbs
                    .iter()
                    .find(|p| p.to_lowercase().starts_with(&d_low))
                    .cloned();
            }
        }
        let Some(db_path) = target_db.or_else(|| extra_dbs.first().cloned()) else {
            failed += 1;
            continue;
        };

        let payload = if trimmed.starts_with("#CUSTOM") {
            format!("{trimmed}\n")
        } else {
            format!("#CUSTOM\n{trimmed}\n")
        };

        grouped.entry(db_path).or_default().push(PendingDraftItem {
            txt_path,
            meta_path,
            file_path,
            edit_file_path,
            lid,
            payload,
        });
    }

    if grouped.is_empty() {
        let msg = if skipped_no_sig > 0 {
            format!(
                "No syncable drafts ready ({skipped_no_sig} skipped — missing VirtualDJ AudioSig or draft metadata)."
            )
        } else {
            "No pending lyric drafts to sync.".to_string()
        };
        return BatchSyncDraftsResult {
            ok: failed == 0,
            reason: (skipped_no_sig > 0).then(|| "no-audiosig".to_string()),
            synced_count: 0,
            skipped_no_sig_count: skipped_no_sig,
            failed_count: failed,
            message: msg,
            backup_paths: Vec::new(),
        };
    }

    let mut synced_count = 0usize;
    let mut backup_paths = Vec::new();
    let mut busy_error: Option<String> = None;

    for (db_path, items) in grouped {
        let mut is_busy = false;
        for suffix in ["-journal", "-wal"] {
            let side = format!("{db_path}{suffix}");
            if let Ok(st) = fs::metadata(&side) {
                if st.len() > 0 {
                    busy_error = Some(format!(
                        "VirtualDJ extra.db has an active {suffix} file ({db_path}). Open & close VirtualDJ cleanly first."
                    ));
                    is_busy = true;
                    break;
                }
            }
        }
        if is_busy {
            failed += items.len();
            continue;
        }

        let backup_path = match create_extra_db_backup(&db_path) {
            Ok(bp) => bp,
            Err(err) => {
                busy_error = Some(format!("Could not create extra.db backup: {err}"));
                failed += items.len();
                continue;
            }
        };
        backup_paths.push(backup_path);

        let tx_res = (|| -> Result<(), String> {
            let conn = Connection::open(&db_path).map_err(|e| e.to_string())?;
            conn.busy_timeout(Duration::from_secs(5))
                .map_err(|e| e.to_string())?;
            conn.execute_batch("BEGIN IMMEDIATE;")
                .map_err(|e| e.to_string())?;
            let mut exec_err: Option<String> = None;
            {
                let mut stmt = conn
                    .prepare("INSERT OR REPLACE INTO lyrics (lid, xml) VALUES (?1, ?2)")
                    .map_err(|e| e.to_string())?;
                for item in &items {
                    if let Err(err) = stmt.execute(params![item.lid, item.payload]) {
                        exec_err = Some(err.to_string());
                        break;
                    }
                }
            }
            if let Some(err) = exec_err {
                let _ = conn.execute_batch("ROLLBACK;");
                Err(err)
            } else {
                conn.execute_batch("COMMIT;").map_err(|e| e.to_string())?;
                Ok(())
            }
        })();

        if let Err(err) = tx_res {
            busy_error = Some(format!("Failed writing extra.db (backup preserved): {err}"));
            failed += items.len();
            continue;
        }

        let mut paths_to_clean: Vec<String> = Vec::new();
        for item in items {
            let _ = fs::remove_file(&item.txt_path);
            let _ = fs::remove_file(&item.meta_path);
            if !item.edit_file_path.is_empty() {
                paths_to_clean.push(item.edit_file_path);
            }
            if !item.file_path.is_empty() {
                paths_to_clean.push(item.file_path);
            }
            synced_count += 1;
        }

        let str_refs: Vec<&str> = paths_to_clean.iter().map(|s| s.as_str()).collect();
        let _ = remove_remix_soup_sidecar_lrc_files(&str_refs);
        let opt_refs: Vec<Option<&str>> = paths_to_clean.iter().map(|s| Some(s.as_str())).collect();
        let _ = clear_karaoke_flag_in_vdj_databases(&opt_refs);
    }

    let message = if synced_count > 0 {
        let mut parts = vec![format!("Synced {synced_count} song draft(s) to VirtualDJ extra.db")];
        if skipped_no_sig > 0 {
            parts.push(format!("{skipped_no_sig} skipped (no AudioSig)"));
        }
        if failed > 0 {
            parts.push(format!("{failed} failed"));
        }
        parts.join(" • ")
    } else {
        busy_error.unwrap_or_else(|| "Could not sync pending drafts.".to_string())
    };

    BatchSyncDraftsResult {
        ok: synced_count > 0 || failed == 0,
        reason: if synced_count == 0 && failed > 0 {
            Some("db-busy".to_string())
        } else {
            None
        },
        synced_count,
        skipped_no_sig_count: skipped_no_sig,
        failed_count: failed,
        message,
        backup_paths,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_url_safe_audio_sig() {
        let sig = "AQIDBAUGBwgJCgsMDQ4PEB-A";
        let lid = decode_vdj_audio_sig_to_lid(sig).unwrap();
        assert_eq!(lid.len(), 18);
    }

    #[test]
    fn hashes_draft_filename_deterministically() {
        let p1 = draft_file_path_for_key("sig:ABC");
        let p2 = draft_file_path_for_key("sig:abc");
        assert_eq!(p1, p2);
        assert!(p1.to_string_lossy().ends_with(".vdjlyrics.txt"));
    }

    #[test]
    fn classifies_song_lyrics_statuses() {
        let sig = "AQIDBAUGBwgJCgsMDQ4PEB-A";
        let lid = decode_vdj_audio_sig_to_lid(sig).unwrap();
        let mut idx = LyricsStatusIndex::default();
        assert_eq!(classify_song_lyrics_status(&idx, None, "/a.mp3"), "no-sig");
        assert_eq!(classify_song_lyrics_status(&idx, Some(sig), "/a.mp3"), "missing");
        idx.extra_db_lids.insert(lid.clone(), false);
        assert_eq!(classify_song_lyrics_status(&idx, Some(sig), "/a.mp3"), "vdj");
        idx.extra_db_lids.insert(lid, true);
        assert_eq!(classify_song_lyrics_status(&idx, Some(sig), "/a.mp3"), "custom");
        idx.draft_stems.insert(draft_stem_for_key(&format!("sig:{sig}")));
        assert_eq!(classify_song_lyrics_status(&idx, Some(sig), "/a.mp3"), "draft");
    }

    #[test]
    fn reads_and_writes_extra_db_lyrics_roundtrip() {
        let dir = std::env::temp_dir().join(format!("remix_soup_lyrics_test_{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let db_path = dir.join("extra.db");
        let lid = decode_vdj_audio_sig_to_lid("AQIDBAUGBwgJCgsMDQ4PEB-A").unwrap();
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute(
                "CREATE TABLE lyrics (lid BLOB PRIMARY KEY, xml TEXT)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO lyrics (lid, xml) VALUES (?1, ?2)",
                params![lid, "#CUSTOM\n[1.00-1.50] Hello\n"],
            )
            .unwrap();
        }
        let xml = query_lyrics_from_extra_db(&db_path.to_string_lossy(), &lid).unwrap();
        assert!(xml.contains("Hello"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extracts_drive_prefix_safely_for_unicode_paths() {
        assert_eq!(extract_drive_prefix("C:é.mp3"), Some("C:"));
        assert_eq!(extract_drive_prefix("D:\\Track.mp3"), Some("D:\\"));
        assert_eq!(extract_drive_prefix("D:/Track.mp3"), Some("D:/"));
        assert_eq!(extract_drive_prefix("/home/track.mp3"), None);
    }
}
