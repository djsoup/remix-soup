use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::paths::{
    app_data_dir, configure_hidden_command, drive_tag_for_path, home_dir, local_backup_timestamp,
    normalize_path_str, write_text_file_atomic,
};

const CACHE_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VdjCueData {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub pos: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub num: Option<f64>,
    #[serde(rename = "type")]
    pub cue_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bpm: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VdjDatabaseTrackMeta {
    pub file_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genre: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub beat_duration: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bpm: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub beatgrid_pos: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub song_length: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_sig: Option<String>,
    #[serde(default)]
    pub cues: Vec<VdjCueData>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_song_xml: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VdjLibraryEditEntry {
    pub file_path: String,
    pub file_name: String,
    pub file_size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub song_length: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bpm: Option<f64>,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VdjLibrarySongEntry {
    pub file_path: String,
    pub file_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genre: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub song_length: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bpm: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_sig: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub flag: Option<u32>,
    #[serde(default)]
    pub lyrics_status: String,
    #[serde(default)]
    pub has_stems: bool,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchVdjSongsArgs {
    pub query: Option<String>,
    pub filter: Option<String>,
    pub sort: Option<String>,
    pub offset: Option<usize>,
    pub limit: Option<usize>,
    pub force_refresh: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VdjSongCounts {
    pub all: usize,
    pub missing: usize,
    pub has_lyrics: usize,
    pub custom: usize,
    pub draft: usize,
    pub no_sig: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchVdjSongsResult {
    pub songs: Vec<VdjLibrarySongEntry>,
    pub total_matched: usize,
    pub counts: VdjSongCounts,
    pub pending_draft_count: usize,
    pub vdj_running: bool,
    pub offset: usize,
    pub limit: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DbFileStat {
    mtime_ms: u128,
    size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiskCacheSchema {
    version: u32,
    updated_at: u128,
    db_paths: Vec<String>,
    db_stats: HashMap<String, DbFileStat>,
    edits: HashMap<String, VdjLibraryEditEntry>,
    track_meta: HashMap<String, VdjDatabaseTrackMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SongDiskCacheSchema {
    version: u32,
    updated_at: u128,
    db_stats: HashMap<String, DbFileStat>,
    songs: Vec<VdjLibrarySongEntry>,
}

struct DbState {
    cached_db_paths: Option<Vec<String>>,
    disk_cache: Option<DiskCacheSchema>,
    songs_cache: Option<SongDiskCacheSchema>,
    raw_db_memory_cache: HashMap<String, (u128, String)>,
}

fn db_state() -> &'static Mutex<DbState> {
    static STATE: OnceLock<Mutex<DbState>> = OnceLock::new();
    STATE.get_or_init(|| {
        Mutex::new(DbState {
            cached_db_paths: None,
            disk_cache: None,
            songs_cache: None,
            raw_db_memory_cache: HashMap::new(),
        })
    })
}

fn cache_file_path() -> PathBuf {
    app_data_dir().join("vdj-library-cache.json")
}

fn songs_cache_file_path() -> PathBuf {
    app_data_dir().join("vdj-songs-cache.json")
}

fn mtime_ms(meta: &fs::Metadata) -> u128 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn unescape_xml(val: &str) -> String {
    val.replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

pub fn escape_xml_attr(val: &str) -> String {
    val.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn parse_attrs(attr_str: &str) -> HashMap<String, String> {
    let re = Regex::new(r#"([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)""#).unwrap();
    let mut out = HashMap::new();
    for caps in re.captures_iter(attr_str) {
        out.insert(caps[1].to_string(), unescape_xml(&caps[2]));
    }
    out
}

fn get_registry_home_folder() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("reg");
        cmd.args(["query", r"HKCU\Software\VirtualDJ", "/v", "HomeFolder"]);
        configure_hidden_command(&mut cmd);
        let out = cmd.output().ok()?;
        if !out.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&out.stdout);
        let re = Regex::new(r"(?i)HomeFolder\s+REG_\w+\s+(.+)").ok()?;
        let caps = re.captures(&text)?;
        Some(caps[1].trim().to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = configure_hidden_command;
        None
    }
}

pub fn discover_vdj_database_paths(force_rescan: bool) -> Vec<String> {
    {
        let state = db_state().lock().unwrap();
        if !force_rescan {
            if let Some(ref paths) = state.cached_db_paths {
                return paths.clone();
            }
        }
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(reg_home) = get_registry_home_folder() {
        candidates.push(PathBuf::from(reg_home).join("database.xml"));
    }
    if let Some(h) = home_dir() {
        candidates.push(h.join("Documents").join("VirtualDJ").join("database.xml"));
        candidates.push(
            h.join("OneDrive")
                .join("Documents")
                .join("VirtualDJ")
                .join("database.xml"),
        );
        #[cfg(target_os = "macos")]
        candidates.push(
            h.join("Library")
                .join("Application Support")
                .join("VirtualDJ")
                .join("database.xml"),
        );
    }
    #[cfg(target_os = "windows")]
    {
        for code in b'C'..=b'Z' {
            let letter = code as char;
            candidates.push(PathBuf::from(format!("{letter}:\\VirtualDJ\\database.xml")));
        }
    }

    let mut seen = HashSet::new();
    let existing: Vec<String> = candidates
        .into_iter()
        .filter(|p| p.is_file())
        .map(|p| normalize_path_str(&p.to_string_lossy()))
        .filter(|p| seen.insert(p.to_lowercase()))
        .collect();

    let mut state = db_state().lock().unwrap();
    state.cached_db_paths = Some(existing.clone());
    existing
}

pub fn parse_song_block(song_xml: &str, file_path: &str) -> VdjDatabaseTrackMeta {
    let mut meta = VdjDatabaseTrackMeta {
        file_path: file_path.to_string(),
        file_size: None,
        author: None,
        title: None,
        genre: None,
        remix: None,
        key: None,
        beat_duration: None,
        bpm: None,
        phase: None,
        beatgrid_pos: None,
        song_length: None,
        audio_sig: None,
        cues: Vec::new(),
        raw_song_xml: Some(song_xml.to_string()),
    };

    if let Some(caps) = Regex::new(r"(?i)<Song\b([^>]*)>").unwrap().captures(song_xml) {
        let a = parse_attrs(&caps[1]);
        if let Some(v) = a.get("FileSize").and_then(|s| s.parse::<u64>().ok()) {
            meta.file_size = Some(v);
        }
    }

    if let Some(caps) = Regex::new(r"(?i)<Tags\b([^>]*)/?>").unwrap().captures(song_xml) {
        let a = parse_attrs(&caps[1]);
        meta.author = a.get("Author").filter(|s| !s.is_empty()).cloned();
        meta.title = a.get("Title").filter(|s| !s.is_empty()).cloned();
        meta.genre = a.get("Genre").filter(|s| !s.is_empty()).cloned();
        meta.remix = a.get("Remix").filter(|s| !s.is_empty()).cloned();
        meta.key = a.get("Key").filter(|s| !s.is_empty()).cloned();
        if let Some(bd) = a.get("Bpm").and_then(|s| s.parse::<f64>().ok()) {
            if bd > 0.0 && bd.is_finite() {
                meta.beat_duration = Some(bd);
                meta.bpm = Some(60.0 / bd);
            }
        }
    }

    if let Some(caps) = Regex::new(r"(?i)<Infos\b([^>]*)/?>").unwrap().captures(song_xml) {
        let a = parse_attrs(&caps[1]);
        if let Some(len) = a.get("SongLength").and_then(|s| s.parse::<f64>().ok()) {
            if len.is_finite() {
                meta.song_length = Some(len);
            }
        }
    }

    if let Some(caps) = Regex::new(r"(?i)<Scan\b([^>]*)/?>").unwrap().captures(song_xml) {
        let a = parse_attrs(&caps[1]);
        if let Some(bd) = a.get("Bpm").and_then(|s| s.parse::<f64>().ok()) {
            if bd > 0.0 && bd.is_finite() {
                meta.beat_duration = Some(bd);
                meta.bpm = Some(60.0 / bd);
            }
        }
        if let Some(ph) = a.get("Phase").and_then(|s| s.parse::<f64>().ok()) {
            if ph.is_finite() {
                meta.phase = Some(ph);
            }
        }
        if meta.key.is_none() {
            meta.key = a.get("Key").filter(|s| !s.is_empty()).cloned();
        }
        meta.audio_sig = a.get("AudioSig").filter(|s| !s.is_empty()).cloned();
    }

    let poi_re = Regex::new(r"(?i)<Poi\b([^>]*)/?>").unwrap();
    for caps in poi_re.captures_iter(song_xml) {
        let a = parse_attrs(&caps[1]);
        let Some(pos) = a.get("Pos").and_then(|s| s.parse::<f64>().ok()) else {
            continue;
        };
        if !pos.is_finite() {
            continue;
        }
        let cue_type = a
            .get("Type")
            .filter(|s| !s.is_empty())
            .cloned()
            .unwrap_or_else(|| "cue".to_string());
        if cue_type == "beatgrid" && meta.beatgrid_pos.is_none() {
            meta.beatgrid_pos = Some(pos);
        }
        meta.cues.push(VdjCueData {
            name: a.get("Name").cloned(),
            pos,
            num: a.get("Num").and_then(|s| s.parse::<f64>().ok()),
            cue_type,
            point: a.get("Point").cloned(),
            color: a.get("Color").cloned(),
            action: a.get("Action").cloned(),
            size: a
                .get("Size")
                .and_then(|s| s.parse::<f64>().ok())
                .filter(|v| v.is_finite()),
            bpm: a
                .get("Bpm")
                .and_then(|s| s.parse::<f64>().ok())
                .filter(|v| v.is_finite()),
        });
    }

    if meta.phase.is_none() {
        meta.phase = meta.beatgrid_pos;
    }

    meta
}

fn ensure_disk_cache_loaded(state: &mut DbState) -> &mut DiskCacheSchema {
    if state.disk_cache.is_none() {
        let p = cache_file_path();
        let loaded = fs::read_to_string(&p)
            .ok()
            .and_then(|raw| serde_json::from_str::<DiskCacheSchema>(&raw).ok())
            .filter(|c| c.version == CACHE_VERSION);
        if let Some(cache) = loaded {
            if !cache.db_paths.is_empty() && state.cached_db_paths.is_none() {
                state.cached_db_paths = Some(
                    cache
                        .db_paths
                        .iter()
                        .filter(|dp| Path::new(dp).is_file())
                        .cloned()
                        .collect(),
                );
            }
            state.disk_cache = Some(cache);
        } else {
            state.disk_cache = Some(DiskCacheSchema {
                version: CACHE_VERSION,
                updated_at: 0,
                db_paths: Vec::new(),
                db_stats: HashMap::new(),
                edits: HashMap::new(),
                track_meta: HashMap::new(),
            });
        }
    }
    state.disk_cache.as_mut().unwrap()
}

fn persist_disk_cache(cache: &mut DiskCacheSchema) {
    cache.updated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    if let Ok(json) = serde_json::to_string(cache) {
        let _ = write_text_file_atomic(&cache_file_path(), &json);
    }
}

fn read_database_cached(db_path: &str) -> Option<String> {
    let meta = fs::metadata(db_path).ok()?;
    let mt = mtime_ms(&meta);
    {
        let state = db_state().lock().unwrap();
        if let Some((cached_mt, ref content)) = state.raw_db_memory_cache.get(db_path) {
            if *cached_mt == mt {
                return Some(content.clone());
            }
        }
    }
    let content = fs::read_to_string(db_path).ok()?;
    let mut state = db_state().lock().unwrap();
    state
        .raw_db_memory_cache
        .insert(db_path.to_string(), (mt, content.clone()));
    Some(content)
}

/// Fast non-regex scanner using `.vdjedit"` substring search.
pub fn extract_vdj_edits_from_database_xml(content: &str) -> Vec<VdjLibraryEditEntry> {
    let mut results = Vec::new();
    let needle = ".vdjedit\"";
    let mut search_from = 0usize;

    while let Some(rel) = content[search_from..].find(needle) {
        let idx = search_from + rel;
        search_from = idx + needle.len();

        let Some(song_start) = content[..idx].rfind("<Song") else {
            continue;
        };
        if idx - song_start > 1024 {
            continue;
        }
        let Some(open_end_rel) = content[song_start..].find('>') else {
            continue;
        };
        let open_end = song_start + open_end_rel;
        if open_end < idx {
            continue;
        }
        let Some(fp_attr_rel) = content[song_start..].find("FilePath=\"") else {
            continue;
        };
        let fp_attr_start = song_start + fp_attr_rel;
        if fp_attr_start > idx {
            continue;
        }
        let fp_val_start = fp_attr_start + 10;
        let Some(fp_val_end_rel) = content[fp_val_start..].find('"') else {
            continue;
        };
        let fp_val_end = fp_val_start + fp_val_end_rel;
        if fp_val_end != idx + 8 {
            continue;
        }
        let is_self_closing = content[song_start..open_end].trim_end().ends_with('/');
        let fp = unescape_xml(&content[fp_val_start..fp_val_end]);
        let block = if is_self_closing {
            &content[song_start..=open_end]
        } else {
            let Some(song_end_rel) = content[open_end + 1..].find("</Song>") else {
                continue;
            };
            let song_end = open_end + 1 + song_end_rel;
            &content[song_start..song_end + 7]
        };
        let meta = parse_song_block(block, &fp);

        let (exists, file_size) = match fs::metadata(&fp) {
            Ok(st) if st.is_file() => (true, st.len()),
            _ => (false, meta.file_size.unwrap_or(0)),
        };

        let file_name = Path::new(&fp)
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| fp.clone());

        results.push(VdjLibraryEditEntry {
            file_path: fp,
            file_name,
            file_size,
            author: meta.author,
            title: meta.title,
            song_length: meta.song_length,
            bpm: meta.bpm,
            exists,
        });
    }

    results
}

pub fn lookup_in_xml_content(content: &str, normalized_target: &str) -> Option<VdjDatabaseTrackMeta> {
    let base_escaped = normalized_target
        .replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    let apos_escaped = base_escaped.replace('\'', "&apos;");

    let needles = if apos_escaped != base_escaped {
        vec![
            format!("FilePath=\"{apos_escaped}\""),
            format!("FilePath=\"{base_escaped}\""),
        ]
    } else {
        vec![format!("FilePath=\"{base_escaped}\"")]
    };

    let mut found_idx = None;
    for needle in &needles {
        if let Some(i) = content.find(needle.as_str()) {
            found_idx = Some(i);
            break;
        }
    }

    if found_idx.is_none() {
        let escaped_re = regex::escape(&apos_escaped);
        if let Ok(re) = Regex::new(&format!(r#"(?i)FilePath="{escaped_re}""#)) {
            if let Some(m) = re.find(content) {
                found_idx = Some(m.start());
            }
        }
    }

    let idx = found_idx?;
    let song_start = content[..idx].rfind("<Song")?;
    let open_tag_end = idx + content[idx..].find('>')?;
    let is_self_closing = content[song_start..open_tag_end].trim_end().ends_with('/');
    let block = if is_self_closing {
        &content[song_start..=open_tag_end]
    } else {
        let song_end = open_tag_end + 1 + content[open_tag_end + 1..].find("</Song>")?;
        &content[song_start..song_end + 7]
    };
    Some(parse_song_block(block, normalized_target))
}

fn extract_media_sources_from_vdj_edit(xml: &str) -> Vec<String> {
    let re = Regex::new(r#"(?i)\bsource="([^"]+)""#).unwrap();
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for caps in re.captures_iter(xml) {
        let p = unescape_xml(&caps[1]).trim().to_string();
        if !p.is_empty() {
            let norm = normalize_path_str(&p);
            if seen.insert(norm.to_lowercase()) {
                out.push(norm);
            }
        }
    }
    out
}

fn sorted_edits(cache: &DiskCacheSchema) -> Vec<VdjLibraryEditEntry> {
    let mut list: Vec<VdjLibraryEditEntry> = cache.edits.values().cloned().collect();
    list.sort_by(|a, b| match b.exists.cmp(&a.exists) {
        std::cmp::Ordering::Equal => a.file_name.to_lowercase().cmp(&b.file_name.to_lowercase()),
        ord => ord,
    });
    list
}

pub fn lookup_vdj_track_meta(target_file_path: &str) -> Option<VdjDatabaseTrackMeta> {
    if target_file_path.trim().is_empty() {
        return None;
    }
    let normalized_target = normalize_path_str(target_file_path);
    let key = normalized_target.to_lowercase();

    {
        let mut state = db_state().lock().unwrap();
        let cache = ensure_disk_cache_loaded(&mut state);
        if let Some(hit) = cache.track_meta.get(&key) {
            if hit.raw_song_xml.is_some() {
                return Some(hit.clone());
            }
        }
    }

    let target_drive = drive_tag_for_path(&normalized_target);
    let mut db_paths = discover_vdj_database_paths(false);
    db_paths.sort_by_key(|p| if drive_tag_for_path(p) == target_drive { 0 } else { 1 });

    for db_path in db_paths {
        let Some(content) = read_database_cached(&db_path) else {
            continue;
        };
        if let Some(found) = lookup_in_xml_content(&content, &normalized_target) {
            let mut state = db_state().lock().unwrap();
            let cache = ensure_disk_cache_loaded(&mut state);
            cache.track_meta.insert(key, found.clone());
            persist_disk_cache(cache);
            return Some(found);
        }
    }

    None
}

pub fn remember_vdj_edit_file(file_path: &str, xml_content: Option<&str>) {
    if file_path.trim().is_empty() {
        return;
    }
    let normalized = normalize_path_str(file_path);
    let key = normalized.to_lowercase();

    let (exists, file_size) = match fs::metadata(&normalized) {
        Ok(st) if st.is_file() => (true, st.len()),
        _ => (false, 0),
    };

    let owned_content = xml_content
        .map(|s| s.to_string())
        .or_else(|| if exists { fs::read_to_string(&normalized).ok() } else { None });

    let parsed_meta = owned_content.and_then(|content| {
        let re = Regex::new(r"(?is)<dbi\b[^>]*>[\s\S]*?</dbi>").ok()?;
        let m = re.find(&content)?;
        Some(parse_song_block(m.as_str(), &normalized))
    });

    let file_name = Path::new(&normalized)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| normalized.clone());

    let mut state = db_state().lock().unwrap();
    let cache = ensure_disk_cache_loaded(&mut state);
    let prev = cache.edits.get(&key).cloned();
    let meta = parsed_meta.as_ref();

    cache.edits.insert(
        key,
        VdjLibraryEditEntry {
            file_path: normalized,
            file_name,
            file_size: if file_size > 0 {
                file_size
            } else {
                prev.as_ref().map(|p| p.file_size).unwrap_or(0)
            },
            author: meta
                .and_then(|m| m.author.clone())
                .or_else(|| prev.as_ref().and_then(|p| p.author.clone())),
            title: meta
                .and_then(|m| m.title.clone())
                .or_else(|| prev.as_ref().and_then(|p| p.title.clone())),
            song_length: meta
                .and_then(|m| m.song_length)
                .or_else(|| prev.as_ref().and_then(|p| p.song_length)),
            bpm: meta
                .and_then(|m| m.bpm)
                .or_else(|| prev.as_ref().and_then(|p| p.bpm)),
            exists,
        },
    );
    persist_disk_cache(cache);
}

pub fn forget_vdj_edit_file(file_path: &str) {
    if file_path.trim().is_empty() {
        return;
    }
    let key = normalize_path_str(file_path).to_lowercase();
    let mut state = db_state().lock().unwrap();
    let cache = ensure_disk_cache_loaded(&mut state);
    let c1 = cache.edits.remove(&key).is_some();
    let c2 = cache.track_meta.remove(&key).is_some();
    if c1 || c2 {
        persist_disk_cache(cache);
    }
}

pub fn rename_vdj_edit_in_cache(old_path: &str, new_path: &str, xml_content: Option<&str>) {
    if old_path.trim().is_empty() || new_path.trim().is_empty() {
        return;
    }
    let old_norm = normalize_path_str(old_path);
    let new_norm = normalize_path_str(new_path);
    let old_key = old_norm.to_lowercase();
    let new_key = new_norm.to_lowercase();

    {
        let mut state = db_state().lock().unwrap();
        let cache = ensure_disk_cache_loaded(&mut state);
        let prev_edit = cache.edits.get(&old_key).cloned();
        let prev_meta = cache.track_meta.get(&old_key).cloned();
        if old_key != new_key {
            cache.edits.remove(&old_key);
            cache.track_meta.remove(&old_key);
        }
        if let Some(mut m) = prev_meta {
            m.file_path = new_norm.clone();
            cache.track_meta.insert(new_key.clone(), m);
        }
        if let Some(mut e) = prev_edit {
            e.file_path = new_norm.clone();
            e.file_name = Path::new(&new_norm)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| new_norm.clone());
            e.exists = true;
            cache.edits.insert(new_key, e);
        }
    }

    remember_vdj_edit_file(&new_norm, xml_content);
}

pub fn refresh_vdj_library_cache(force_rescan: bool) -> Vec<VdjLibraryEditEntry> {
    let db_paths = discover_vdj_database_paths(force_rescan);
    let mut any_changed = false;
    let mut loaded_contents: HashMap<String, String> = HashMap::new();

    for db_path in &db_paths {
        let Ok(st) = fs::metadata(db_path) else {
            continue;
        };
        let mt = mtime_ms(&st);
        let size = st.len();

        let needs_read = {
            let mut state = db_state().lock().unwrap();
            let cache = ensure_disk_cache_loaded(&mut state);
            match cache.db_stats.get(db_path) {
                Some(prev) if !force_rescan && prev.mtime_ms == mt && prev.size == size => false,
                _ => true,
            }
        };

        if !needs_read {
            continue;
        }
        any_changed = true;

        let Some(content) = read_database_cached(db_path) else {
            continue;
        };
        let found_edits = extract_vdj_edits_from_database_xml(&content);
        loaded_contents.insert(db_path.clone(), content);

        let mut state = db_state().lock().unwrap();
        let cache = ensure_disk_cache_loaded(&mut state);
        for entry in found_edits {
            cache
                .edits
                .insert(entry.file_path.to_lowercase(), entry);
        }
        cache
            .db_stats
            .insert(db_path.clone(), DbFileStat { mtime_ms: mt, size });
    }

    let mut needed_sources: HashSet<String> = HashSet::new();
    {
        let mut state = db_state().lock().unwrap();
        let cache = ensure_disk_cache_loaded(&mut state);
        cache.db_paths = db_paths.clone();

        for entry in cache.edits.values_mut() {
            match fs::metadata(&entry.file_path) {
                Ok(st) if st.is_file() => {
                    entry.exists = true;
                    entry.file_size = st.len();
                }
                _ => {
                    entry.exists = false;
                }
            }
            if entry.exists && any_changed {
                if let Ok(xml) = fs::read_to_string(&entry.file_path) {
                    for src in extract_media_sources_from_vdj_edit(&xml) {
                        if !cache.track_meta.contains_key(&src.to_lowercase()) {
                            needed_sources.insert(src);
                        }
                    }
                }
            }
        }
    }

    for src in needed_sources {
        let key = src.to_lowercase();
        for db_path in &db_paths {
            let content_opt = loaded_contents
                .get(db_path)
                .cloned()
                .or_else(|| read_database_cached(db_path));
            let Some(content) = content_opt else {
                continue;
            };
            if let Some(found) = lookup_in_xml_content(&content, &src) {
                let mut state = db_state().lock().unwrap();
                let cache = ensure_disk_cache_loaded(&mut state);
                cache.track_meta.insert(key, found);
                break;
            }
        }
    }

    let mut state = db_state().lock().unwrap();
    let cache = ensure_disk_cache_loaded(&mut state);
    persist_disk_cache(cache);
    sorted_edits(cache)
}

pub fn list_vdj_library_edits(force_refresh: bool) -> Vec<VdjLibraryEditEntry> {
    if !force_refresh {
        let cached = {
            let mut state = db_state().lock().unwrap();
            let cache = ensure_disk_cache_loaded(&mut state);
            sorted_edits(cache)
        };
        if !cached.is_empty() {
            thread::spawn(|| {
                let _ = refresh_vdj_library_cache(false);
            });
            return cached;
        }
    }
    refresh_vdj_library_cache(force_refresh)
}

pub fn warm_vdj_library_cache() {
    {
        let mut state = db_state().lock().unwrap();
        let _ = ensure_disk_cache_loaded(&mut state);
    }
    thread::spawn(|| {
        thread::sleep(Duration::from_millis(400));
        let _ = refresh_vdj_library_cache(false);
    });
}

/// Clears VirtualDJ's Karaoke flag bit (0x20 = 32) in `database.xml` for matching paths
/// ONLY when VirtualDJ is closed and bit 32 is currently set. Creates timestamped backups
/// in AppData (`database-xml-backups/`, keeping latest 5 per drive) and writes atomically.
pub fn clear_karaoke_flag_in_vdj_databases(target_paths: &[Option<&str>]) -> usize {
    let wanted: HashSet<String> = target_paths
        .iter()
        .filter_map(|p| *p)
        .map(|p| p.trim())
        .filter(|p| !p.is_empty())
        .map(|p| normalize_path_str(p).to_lowercase())
        .collect();
    if wanted.is_empty() {
        return 0;
    }

    let db_paths = discover_vdj_database_paths(false);
    let song_re = Regex::new(r"<Song\s+([^>]+)>").unwrap();
    let fp_re = Regex::new(r#"(?i)\bFilePath="([^"]+)""#).unwrap();
    let flag_re = Regex::new(r#"(?i)\bFlag="(\d+)""#).unwrap();
    let mut total_cleared = 0usize;

    for db_path in db_paths {
        let Ok(xml) = fs::read_to_string(&db_path) else {
            continue;
        };

        let mut cleared_in_db = 0usize;
        let updated = song_re.replace_all(&xml, |caps: &regex::Captures| {
            let full = caps[0].to_string();
            let attr_str = &caps[1];
            let Some(fp_m) = fp_re.captures(attr_str) else {
                return full;
            };
            let decoded_fp = unescape_xml(&fp_m[1]);
            if !wanted.contains(&normalize_path_str(&decoded_fp).to_lowercase()) {
                return full;
            }
            let Some(flag_m) = flag_re.captures(attr_str) else {
                return full;
            };
            let Ok(old_flag) = flag_m[1].parse::<u32>() else {
                return full;
            };
            if (old_flag & 32) == 0 {
                return full;
            }
            let is_vdjedit = decoded_fp.to_lowercase().ends_with(".vdjedit");
            let new_flag = if is_vdjedit {
                (old_flag & !32) | 64
            } else {
                old_flag & !32
            };
            cleared_in_db += 1;
            flag_re
                .replace(&full, format!("Flag=\"{new_flag}\""))
                .to_string()
        });

        if cleared_in_db == 0 {
            continue;
        }

        let backup_dir = app_data_dir().join("database-xml-backups");
        let _ = fs::create_dir_all(&backup_dir);
        let prefix = format!("{}_database_", drive_tag_for_path(&db_path));
        let stamp = local_backup_timestamp();
        let backup_path = backup_dir.join(format!("{prefix}{stamp}.xml.bak"));
        if fs::copy(&db_path, &backup_path).is_err() {
            continue;
        }

        if let Ok(entries) = fs::read_dir(&backup_dir) {
            let mut files: Vec<String> = entries
                .flatten()
                .map(|e| e.file_name().to_string_lossy().to_string())
                .filter(|f| f.starts_with(&prefix) && f.ends_with(".xml.bak"))
                .collect();
            files.sort();
            files.reverse();
            for old in files.into_iter().skip(5) {
                let _ = fs::remove_file(backup_dir.join(old));
            }
        }

        if write_text_file_atomic(Path::new(&db_path), &updated).is_ok() {
            let mut state = db_state().lock().unwrap();
            state.raw_db_memory_cache.remove(&db_path);
            total_cleared += cleared_in_db;
        }
    }

    total_cleared
}

fn attr_value_fast(attrs: &str, name: &str) -> Option<String> {
    let needle = format!("{name}=\"");
    let start = attrs.find(&needle)? + needle.len();
    let end_rel = attrs[start..].find('"')?;
    let val = &attrs[start..start + end_rel];
    if val.is_empty() {
        None
    } else {
        Some(unescape_xml(val))
    }
}

fn is_virtual_or_skipped_song_path(path: &str) -> bool {
    let lower = path.trim().to_lowercase();
    if lower.is_empty()
        || lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("netsearch://")
        || lower.starts_with("vdj://")
        || lower.starts_with("spotify:")
    {
        return true;
    }
    lower.ends_with(".vdjedit")
        || lower.ends_with(".vdjcache")
        || lower.ends_with(".vdjstems")
        || lower.ends_with(".lrc")
        || lower.ends_with(".txt")
        || lower.ends_with(".xml")
}

/// Fast bulk scanner for all local audio/video `<Song>` entries in a VirtualDJ `database.xml`.
/// Uses `OnceLock<Regex>` and substring scanning so 50k+ song libraries parse in milliseconds.
pub fn extract_all_songs_from_database_xml(content: &str) -> Vec<VdjLibrarySongEntry> {
    static TAGS_RE: OnceLock<Regex> = OnceLock::new();
    static INFOS_RE: OnceLock<Regex> = OnceLock::new();
    static SCAN_RE: OnceLock<Regex> = OnceLock::new();

    let tags_re = TAGS_RE.get_or_init(|| Regex::new(r"(?i)<Tags\b([^>]*)/?>").unwrap());
    let infos_re = INFOS_RE.get_or_init(|| Regex::new(r"(?i)<Infos\b([^>]*)/?>").unwrap());
    let scan_re = SCAN_RE.get_or_init(|| Regex::new(r"(?i)<Scan\b([^>]*)/?>").unwrap());

    let mut out = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut cursor = 0usize;

    while let Some(rel) = content[cursor..].find("<Song ") {
        let start = cursor + rel;
        let Some(open_end_rel) = content[start..].find('>') else {
            break;
        };
        let open_end = start + open_end_rel;
        let open_attrs = &content[start + 6..open_end];
        let is_self_closing = open_attrs.trim_end().ends_with('/');
        let block_end = if is_self_closing {
            cursor = open_end + 1;
            open_end + 1
        } else {
            let Some(close_rel) = content[open_end + 1..].find("</Song>") else {
                break;
            };
            let end = open_end + 1 + close_rel;
            cursor = end + 7;
            end
        };

        let Some(raw_fp) = attr_value_fast(open_attrs, "FilePath") else {
            continue;
        };
        if is_virtual_or_skipped_song_path(&raw_fp) {
            continue;
        }
        let norm_fp = normalize_path_str(&raw_fp);
        let dedupe_key = norm_fp.to_lowercase();
        if !seen.insert(dedupe_key) {
            continue;
        }

        let flag = attr_value_fast(open_attrs, "Flag").and_then(|s| s.parse::<u32>().ok());
        let body = if block_end > open_end + 1 {
            &content[open_end + 1..block_end]
        } else {
            ""
        };

        let mut author = None;
        let mut title = None;
        let mut remix = None;
        let mut genre = None;
        let mut key = None;
        let mut bpm = None;
        let mut song_length = None;
        let mut phase = None;
        let mut audio_sig = None;

        if let Some(caps) = tags_re.captures(body) {
            let a = &caps[1];
            author = attr_value_fast(a, "Author");
            title = attr_value_fast(a, "Title");
            remix = attr_value_fast(a, "Remix");
            genre = attr_value_fast(a, "Genre");
            key = attr_value_fast(a, "Key");
            if let Some(bd) = attr_value_fast(a, "Bpm").and_then(|s| s.parse::<f64>().ok()) {
                if bd > 0.0 && bd.is_finite() {
                    bpm = Some(60.0 / bd);
                }
            }
        }
        if let Some(caps) = infos_re.captures(body) {
            let a = &caps[1];
            if let Some(len) = attr_value_fast(a, "SongLength").and_then(|s| s.parse::<f64>().ok()) {
                if len.is_finite() && len > 0.0 {
                    song_length = Some(len);
                }
            }
        }
        if let Some(caps) = scan_re.captures(body) {
            let a = &caps[1];
            if let Some(bd) = attr_value_fast(a, "Bpm").and_then(|s| s.parse::<f64>().ok()) {
                if bd > 0.0 && bd.is_finite() {
                    bpm = Some(60.0 / bd);
                }
            }
            if let Some(ph) = attr_value_fast(a, "Phase").and_then(|s| s.parse::<f64>().ok()) {
                if ph.is_finite() {
                    phase = Some(ph);
                }
            }
            if key.is_none() {
                key = attr_value_fast(a, "Key");
            }
            audio_sig = attr_value_fast(a, "AudioSig");
        }

        let file_name = Path::new(&norm_fp)
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| norm_fp.clone());

        out.push(VdjLibrarySongEntry {
            file_path: norm_fp,
            file_name,
            author,
            title,
            remix,
            genre,
            key,
            song_length,
            bpm,
            phase,
            audio_sig,
            flag,
            lyrics_status: String::new(),
            has_stems: false,
        });
    }

    out
}

fn ensure_songs_cache_loaded(state: &mut DbState) -> &mut SongDiskCacheSchema {
    if state.songs_cache.is_none() {
        let loaded = fs::read_to_string(songs_cache_file_path())
            .ok()
            .and_then(|raw| serde_json::from_str::<SongDiskCacheSchema>(&raw).ok())
            .filter(|c| c.version == CACHE_VERSION);
        state.songs_cache = Some(loaded.unwrap_or(SongDiskCacheSchema {
            version: CACHE_VERSION,
            updated_at: 0,
            db_stats: HashMap::new(),
            songs: Vec::new(),
        }));
    }
    state.songs_cache.as_mut().unwrap()
}

pub fn refresh_vdj_songs_cache(force_rescan: bool) -> Vec<VdjLibrarySongEntry> {
    let db_paths = discover_vdj_database_paths(force_rescan);
    let mut current_stats: HashMap<String, DbFileStat> = HashMap::new();
    for p in &db_paths {
        if let Ok(st) = fs::metadata(p) {
            current_stats.insert(
                p.clone(),
                DbFileStat {
                    mtime_ms: mtime_ms(&st),
                    size: st.len(),
                },
            );
        }
    }

    let needs_rebuild = {
        let mut state = db_state().lock().unwrap();
        let cache = ensure_songs_cache_loaded(&mut state);
        if force_rescan || (cache.songs.is_empty() && !current_stats.is_empty()) {
            true
        } else if cache.db_stats.len() != current_stats.len() {
            true
        } else {
            current_stats.iter().any(|(k, stat)| {
                cache
                    .db_stats
                    .get(k)
                    .map(|prev| prev.mtime_ms != stat.mtime_ms || prev.size != stat.size)
                    .unwrap_or(true)
            })
        }
    };

    if !needs_rebuild {
        let mut state = db_state().lock().unwrap();
        return ensure_songs_cache_loaded(&mut state).songs.clone();
    }

    let mut merged: Vec<VdjLibrarySongEntry> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for db_path in &db_paths {
        let Some(content) = read_database_cached(db_path) else {
            continue;
        };
        for song in extract_all_songs_from_database_xml(&content) {
            if seen.insert(song.file_path.to_lowercase()) {
                merged.push(song);
            }
        }
    }

    let mut state = db_state().lock().unwrap();
    let cache = ensure_songs_cache_loaded(&mut state);
    cache.db_stats = current_stats;
    cache.songs = merged.clone();
    cache.updated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    if let Ok(json) = serde_json::to_string(cache) {
        let _ = write_text_file_atomic(&songs_cache_file_path(), &json);
    }

    merged
}

pub fn search_vdj_songs(args: SearchVdjSongsArgs) -> SearchVdjSongsResult {
    let force = args.force_refresh.unwrap_or(false);
    let all_songs = refresh_vdj_songs_cache(force);
    let status_idx = crate::vdj_lyrics::build_lyrics_status_index();
    let pending_draft_count = crate::vdj_lyrics::count_pending_lyric_drafts();
    let vdj_running = crate::vdj_lyrics::is_virtual_dj_running();

    let mut counts = VdjSongCounts::default();
    let mut annotated: Vec<VdjLibrarySongEntry> = Vec::with_capacity(all_songs.len());
    let filter_mode = args.filter.as_deref().unwrap_or("all").to_lowercase();
    let tokens: Vec<String> = args
        .query
        .unwrap_or_default()
        .to_lowercase()
        .split_whitespace()
        .map(|s| s.to_string())
        .collect();

    for mut song in all_songs {
        let st = crate::vdj_lyrics::classify_song_lyrics_status(
            &status_idx,
            song.audio_sig.as_deref(),
            &song.file_path,
        );
        song.lyrics_status = st.to_string();

        counts.all += 1;
        match st {
            "missing" => counts.missing += 1,
            "vdj" => counts.has_lyrics += 1,
            "custom" => {
                counts.has_lyrics += 1;
                counts.custom += 1;
            }
            "draft" => counts.draft += 1,
            "no-sig" => counts.no_sig += 1,
            _ => {}
        }

        let passes_filter = match filter_mode.as_str() {
            "missing" => st == "missing",
            "has-lyrics" => st == "vdj" || st == "custom",
            "custom" => st == "custom",
            "draft" => st == "draft",
            "no-sig" => st == "no-sig",
            _ => true,
        };
        if !passes_filter {
            continue;
        }

        if !tokens.is_empty() {
            let haystack = format!(
                "{} {} {} {} {} {}",
                song.author.as_deref().unwrap_or(""),
                song.title.as_deref().unwrap_or(""),
                song.remix.as_deref().unwrap_or(""),
                song.genre.as_deref().unwrap_or(""),
                song.file_name,
                song.file_path,
            )
            .to_lowercase();
            if !tokens.iter().all(|tok| haystack.contains(tok.as_str())) {
                continue;
            }
        }

        annotated.push(song);
    }

    let sort_key = args.sort.as_deref().unwrap_or("artist").to_lowercase();
    annotated.sort_by(|a, b| match sort_key.as_str() {
        "title" => a
            .title
            .as_deref()
            .unwrap_or(&a.file_name)
            .to_lowercase()
            .cmp(&b.title.as_deref().unwrap_or(&b.file_name).to_lowercase()),
        "bpm" => a
            .bpm
            .unwrap_or(0.0)
            .partial_cmp(&b.bpm.unwrap_or(0.0))
            .unwrap_or(std::cmp::Ordering::Equal),
        "duration" => a
            .song_length
            .unwrap_or(0.0)
            .partial_cmp(&b.song_length.unwrap_or(0.0))
            .unwrap_or(std::cmp::Ordering::Equal),
        "status" => a.lyrics_status.cmp(&b.lyrics_status),
        _ => {
            let aa = a.author.as_deref().unwrap_or(&a.file_name).to_lowercase();
            let ba = b.author.as_deref().unwrap_or(&b.file_name).to_lowercase();
            match aa.cmp(&ba) {
                std::cmp::Ordering::Equal => a
                    .title
                    .as_deref()
                    .unwrap_or(&a.file_name)
                    .to_lowercase()
                    .cmp(&b.title.as_deref().unwrap_or(&b.file_name).to_lowercase()),
                ord => ord,
            }
        }
    });

    let total_matched = annotated.len();
    let limit = args.limit.unwrap_or(100).clamp(1, 500);
    let offset = args.offset.unwrap_or(0).min(total_matched);
    let end = (offset + limit).min(total_matched);

    let mut page: Vec<VdjLibrarySongEntry> = annotated.into_iter().skip(offset).take(end - offset).collect();
    for s in &mut page {
        s.has_stems = crate::vdj_stems::find_vdj_stems_file(&s.file_path).is_some();
    }

    SearchVdjSongsResult {
        songs: page,
        total_matched,
        counts,
        pending_draft_count,
        vdj_running,
        offset,
        limit,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_song_block_and_cues() {
        let xml = r#"<Song FilePath="D:\Music\Track.mp3" FileSize="12345">
  <Tags Author="DJ Test" Title="Demo" Key="8A" Bpm="0.5" />
  <Infos SongLength="180.5" />
  <Scan Bpm="0.48" Phase="0.12" AudioSig="AAAAAAAAAAAAAAAAAAAAAAAA" />
  <Poi Name="Intro" Pos="0.12" Type="beatgrid" />
  <Poi Name="Drop" Pos="32.0" Num="1" Type="cue" Color="4294901760" />
  <Poi Pos="10.0" Type="automix" Point="fadeStart" />
</Song>"#;
        let meta = parse_song_block(xml, r"D:\Music\Track.mp3");
        assert_eq!(meta.author.as_deref(), Some("DJ Test"));
        assert_eq!(meta.title.as_deref(), Some("Demo"));
        assert_eq!(meta.audio_sig.as_deref(), Some("AAAAAAAAAAAAAAAAAAAAAAAA"));
        assert_eq!(meta.cues.len(), 3);
        assert!((meta.bpm.unwrap() - 125.0).abs() < 0.01);
        assert_eq!(meta.cues[1].cue_type, "cue");
        assert_eq!(meta.cues[2].point.as_deref(), Some("fadeStart"));
    }

    #[test]
    fn extracts_vdjedit_entries_from_db_xml() {
        let db = r#"<VirtualDJ_Database Version="2024">
  <Song FilePath="/tmp/My Mix.vdjedit" FileSize="999">
    <Tags Author="Soup" Title="My Mix" />
    <Infos SongLength="200" />
  </Song>
  <Song FilePath="/tmp/Other.mp3" FileSize="100"></Song>
</VirtualDJ_Database>"#;
        let edits = extract_vdj_edits_from_database_xml(db);
        assert_eq!(edits.len(), 1);
        assert_eq!(edits[0].title.as_deref(), Some("My Mix"));
    }

    #[test]
    fn extracts_all_local_songs_and_skips_virtual_or_edits() {
        let db = r#"<VirtualDJ_Database Version="2024">
  <Song FilePath="D:\Music\Artist - Hit.mp3" FileSize="1234" Flag="0">
    <Tags Author="Artist" Title="Hit" Remix="Intro Clean" Genre="Pop" Key="8A" />
    <Infos SongLength="210.5" />
    <Scan Bpm="0.5" Phase="0.2" AudioSig="AQIDBAUGBwgJCgsMDQ4PEB-A" />
  </Song>
  <Song FilePath="D:\Videos\Clip.mp4" FileSize="5678" Flag="64">
    <Tags Author="VJ" Title="Clip" />
  </Song>
  <Song FilePath="D:\Music\Skip.vdjedit" FileSize="99"></Song>
  <Song FilePath="netsearch://track123" FileSize="0" />
</VirtualDJ_Database>"#;
        let songs = extract_all_songs_from_database_xml(db);
        assert_eq!(songs.len(), 2);
        assert_eq!(songs[0].author.as_deref(), Some("Artist"));
        assert_eq!(songs[0].remix.as_deref(), Some("Intro Clean"));
        assert_eq!(songs[0].audio_sig.as_deref(), Some("AQIDBAUGBwgJCgsMDQ4PEB-A"));
        assert!((songs[0].bpm.unwrap() - 120.0).abs() < 0.01);
        assert_eq!(songs[1].file_name, "Clip.mp4");
    }

    #[test]
    fn looks_up_apostrophe_paths_case_insensitively() {
        let db = r#"<Song FilePath="D:\Music\Don&apos;t Stop.mp3"><Tags Title="Don't Stop" /></Song>"#;
        let found = lookup_in_xml_content(db, r"d:\music\don't stop.mp3").unwrap();
        assert_eq!(found.title.as_deref(), Some("Don't Stop"));
    }

    #[test]
    fn lookup_handles_self_closing_song_without_bleeding_into_next_song() {
        let db = r#"<VirtualDJ_Database Version="2024">
  <Song FilePath="D:\Music\Empty.mp3" FileSize="100" />
  <Song FilePath="D:\Music\Next.mp3" FileSize="200">
    <Tags Title="Wrong Track" />
    <Scan AudioSig="AQIDBAUGBwgJCgsMDQ4PEB-A" />
  </Song>
</VirtualDJ_Database>"#;
        let found = lookup_in_xml_content(db, r"D:\Music\Empty.mp3").unwrap();
        assert_eq!(found.title, None);
        assert_eq!(found.audio_sig, None);
    }
}
