use std::collections::HashSet;
use std::sync::OnceLock;
use std::time::Duration;

use regex::Regex;
use reqwest::header::USER_AGENT;
use serde::{Deserialize, Serialize};

const LRCLIB_USER_AGENT: &str = "Remix-Soup/1.0 (https://github.com/djsoup/remix-soup)";
const LRCLIB_BASE_URL: &str = "https://lrclib.net/api";

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchOnlineLyricsArgs {
    pub artist: Option<String>,
    pub title: Option<String>,
    pub file_name: Option<String>,
    pub duration: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineLyricsCandidate {
    pub id: i64,
    pub track_name: String,
    pub artist_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    pub instrumental: bool,
    pub has_synced: bool,
    pub has_plain: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synced_lyrics: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plain_lyrics: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_diff_sec: Option<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrcLibRecord {
    id: i64,
    #[serde(default)]
    track_name: String,
    #[serde(default)]
    artist_name: String,
    album_name: Option<String>,
    duration: Option<f64>,
    #[serde(default)]
    instrumental: bool,
    plain_lyrics: Option<String>,
    synced_lyrics: Option<String>,
}

impl LrcLibRecord {
    fn into_candidate(self, target_duration: Option<f64>) -> OnlineLyricsCandidate {
        let synced = self
            .synced_lyrics
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let plain = self
            .plain_lyrics
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let duration_diff_sec = match (self.duration, target_duration) {
            (Some(c), Some(t)) if c.is_finite() && t.is_finite() && t > 0.0 => Some((c - t).abs()),
            _ => None,
        };
        OnlineLyricsCandidate {
            id: self.id,
            track_name: self.track_name,
            artist_name: self.artist_name,
            album_name: self.album_name.filter(|s| !s.trim().is_empty()),
            duration: self.duration,
            instrumental: self.instrumental,
            has_synced: synced.is_some(),
            has_plain: plain.is_some(),
            synced_lyrics: synced,
            plain_lyrics: plain,
            duration_diff_sec,
        }
    }
}

/// Strips common DJ pool tags, BPM markers, Camelot keys, extensions, and `feat.` clauses
/// so remix/intro/club edits match the canonical song lyrics on LRCLIB.
pub fn clean_dj_query(raw: &str) -> String {
    static EXT_RE: OnceLock<Regex> = OnceLock::new();
    static BRACKET_RE: OnceLock<Regex> = OnceLock::new();
    static FEAT_RE: OnceLock<Regex> = OnceLock::new();
    static CAMELOT_BPM_RE: OnceLock<Regex> = OnceLock::new();
    static WS_RE: OnceLock<Regex> = OnceLock::new();
    static DJ_TAG_RE: OnceLock<Regex> = OnceLock::new();

    let ext_re = EXT_RE.get_or_init(|| {
        Regex::new(r"(?i)\.(mp3|wav|flac|m4a|aac|ogg|mp4|mov|mkv|webm|vdjedit)$").unwrap()
    });
    let dj_tag_re = DJ_TAG_RE.get_or_init(|| {
        Regex::new(
            r"(?i)\b(clean|dirty|explicit|intro|outro|extended|radio\s*edit|quick\s*hit|qh|short\s*edit|acapella|instrumental|remix|vip|mix|edit|version|remaster(?:ed)?|transition|hd|4k|official\s*(?:music\s*)?video|lyric\s*video|audio|club|main|super\s*short|bpm|\d{2,3}\s*bpm|\d{1,2}[ab])\b",
        )
        .unwrap()
    });
    let bracket_re = BRACKET_RE.get_or_init(|| Regex::new(r"[\(\[\{]([^\)\]\}]*)[\)\]\}]").unwrap());
    let feat_re = FEAT_RE.get_or_init(|| {
        Regex::new(r"(?i)\s+(?:feat\.?|ft\.?|featuring)\s+.+$").unwrap()
    });
    let camelot_bpm_re = CAMELOT_BPM_RE
        .get_or_init(|| Regex::new(r"(?i)(?:^|\s)(?:\d{2,3}\s*bpm|\d{1,2}[ab])(?:\s|$)").unwrap());
    let ws_re = WS_RE.get_or_init(|| Regex::new(r"\s+").unwrap());

    let no_ext = ext_re.replace(raw.trim(), "");
    let replaced_underscores = no_ext.replace('_', " ");

    // Drop bracketed groups that look like DJ/video tags; preserve meaningful subtitles
    let stripped_brackets = bracket_re.replace_all(&replaced_underscores, |caps: &regex::Captures| {
        let inner = caps[1].trim();
        if dj_tag_re.is_match(inner) {
            " ".to_string()
        } else {
            format!(" {inner} ")
        }
    });

    let no_feat = feat_re.replace(&stripped_brackets, "");
    let no_bpm = camelot_bpm_re.replace_all(&no_feat, " ");
    let collapsed = ws_re.replace_all(&no_bpm, " ");
    collapsed
        .trim()
        .trim_matches(|c: char| c == '-' || c == '–' || c == '—' || c == '|' || c == ' ')
        .to_string()
}

pub fn derive_artist_title(
    artist: Option<&str>,
    title: Option<&str>,
    file_name: Option<&str>,
) -> (String, String) {
    let mut a = artist.unwrap_or("").trim().to_string();
    let mut t = title.unwrap_or("").trim().to_string();

    if (a.is_empty() || t.is_empty()) && file_name.is_some() {
        let fn_raw = file_name.unwrap_or("").trim();
        static EXT_RE: OnceLock<Regex> = OnceLock::new();
        let ext_re = EXT_RE.get_or_init(|| {
            Regex::new(r"(?i)\.(mp3|wav|flac|m4a|aac|ogg|mp4|mov|mkv|webm|vdjedit)$").unwrap()
        });
        let stem = ext_re.replace(fn_raw, "");
        let split_opt = stem
            .split_once(" - ")
            .or_else(|| stem.split_once(" — "))
            .or_else(|| stem.split_once(" – "));
        if let Some((left, right)) = split_opt {
            if a.is_empty() {
                a = left.trim().to_string();
            }
            if t.is_empty() {
                t = right.trim().to_string();
            }
        } else if t.is_empty() {
            t = stem.trim().to_string();
        }
    }

    (a, t)
}

pub fn rank_online_candidates(candidates: &mut [OnlineLyricsCandidate]) {
    candidates.sort_by(|a, b| {
        // 1. Prefer candidates that actually contain lyrics (non-empty synced or plain)
        let a_has_any = a.has_synced || a.has_plain;
        let b_has_any = b.has_synced || b.has_plain;
        match b_has_any.cmp(&a_has_any) {
            std::cmp::Ordering::Equal => {}
            ord => return ord,
        }
        // 2. Prefer non-instrumental
        match a.instrumental.cmp(&b.instrumental) {
            std::cmp::Ordering::Equal => {}
            ord => return ord,
        }
        // 3. Prefer synced LRC over plain text
        match b.has_synced.cmp(&a.has_synced) {
            std::cmp::Ordering::Equal => {}
            ord => return ord,
        }
        // 4. Closest duration match wins
        let da = a.duration_diff_sec.unwrap_or(9999.0);
        let db = b.duration_diff_sec.unwrap_or(9999.0);
        da.partial_cmp(&db).unwrap_or(std::cmp::Ordering::Equal)
    });
}

fn build_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))
}

pub async fn search_online_lyrics(
    args: SearchOnlineLyricsArgs,
) -> Result<Vec<OnlineLyricsCandidate>, String> {
    let (raw_artist, raw_title) = derive_artist_title(
        args.artist.as_deref(),
        args.title.as_deref(),
        args.file_name.as_deref(),
    );
    let clean_artist = clean_dj_query(&raw_artist);
    let clean_title = clean_dj_query(&raw_title);

    if clean_artist.is_empty() && clean_title.is_empty() {
        return Err("Provide an artist or title to search online lyrics.".to_string());
    }

    let client = build_client()?;
    let mut seen_ids = HashSet::new();
    let mut results: Vec<OnlineLyricsCandidate> = Vec::new();
    let target_dur = args.duration.filter(|d| d.is_finite() && *d > 0.0);

    // 1. Exact lookup via /api/get when both artist and title are available
    if !raw_artist.is_empty() && !raw_title.is_empty() {
        let mut params: Vec<(&str, String)> = vec![
            ("artist_name", raw_artist.clone()),
            ("track_name", raw_title.clone()),
        ];
        if let Some(d) = target_dur {
            params.push(("duration", d.round().to_string()));
        }
        if let Ok(resp) = client
            .get(format!("{LRCLIB_BASE_URL}/get"))
            .header(USER_AGENT, LRCLIB_USER_AGENT)
            .query(&params)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(rec) = resp.json::<LrcLibRecord>().await {
                    if seen_ids.insert(rec.id) {
                        results.push(rec.into_candidate(target_dur));
                    }
                }
            }
        }
    }

    // 2. Structured search with cleaned artist/title
    let mut last_err: Option<String> = None;
    let search_attempts: Vec<Vec<(&str, String)>> = {
        let mut attempts = Vec::new();
        if !clean_artist.is_empty() && !clean_title.is_empty() {
            attempts.push(vec![
                ("artist_name", clean_artist.clone()),
                ("track_name", clean_title.clone()),
            ]);
            attempts.push(vec![("q", format!("{clean_artist} {clean_title}"))]);
        } else if !clean_title.is_empty() {
            attempts.push(vec![("q", clean_title.clone())]);
        } else {
            attempts.push(vec![("q", clean_artist.clone())]);
        }
        attempts
    };

    for (idx, query_params) in search_attempts.into_iter().enumerate() {
        // Avoid redundant broad search if structured search already found synced lyrics
        if idx > 0 && results.iter().any(|r| r.has_synced) {
            break;
        }
        match client
            .get(format!("{LRCLIB_BASE_URL}/search"))
            .header(USER_AGENT, LRCLIB_USER_AGENT)
            .query(&query_params)
            .send()
            .await
        {
            Ok(resp) => {
                if resp.status().is_success() {
                    if let Ok(records) = resp.json::<Vec<LrcLibRecord>>().await {
                        for rec in records {
                            if seen_ids.insert(rec.id) {
                                results.push(rec.into_candidate(target_dur));
                            }
                        }
                    }
                } else if resp.status().as_u16() != 404 {
                    last_err = Some(format!("LRCLIB returned HTTP {}", resp.status()));
                }
            }
            Err(e) => {
                last_err = Some(format!("Unable to reach LRCLIB: {e}"));
            }
        }
    }

    if results.is_empty() {
        if let Some(err) = last_err {
            return Err(err);
        }
    }

    rank_online_candidates(&mut results);
    results.truncate(15);
    Ok(results)
}

pub async fn fetch_best_online_match(
    args: SearchOnlineLyricsArgs,
) -> Result<Option<OnlineLyricsCandidate>, String> {
    let candidates = search_online_lyrics(args).await?;
    Ok(candidates
        .into_iter()
        .find(|c| !c.instrumental && (c.has_synced || c.has_plain)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_dj_pool_tags_and_extensions() {
        assert_eq!(
            clean_dj_query("Blinding Lights (Intro Clean) [128 BPM] (8A).mp3"),
            "Blinding Lights"
        );
        assert_eq!(
            clean_dj_query("Sicko Mode feat. Drake (Dirty Extended Mix)"),
            "Sicko Mode"
        );
    }

    #[test]
    fn derives_artist_and_title_from_filename() {
        let (a, t) = derive_artist_title(None, None, Some("Daft Punk - One More Time (Clean).mp3"));
        assert_eq!(a, "Daft Punk");
        assert_eq!(t, "One More Time (Clean)");
    }

    #[test]
    fn ranks_synced_closest_duration_first() {
        let mut items = vec![
            OnlineLyricsCandidate {
                id: 1,
                track_name: "Track".into(),
                artist_name: "Artist".into(),
                album_name: None,
                duration: Some(200.0),
                instrumental: false,
                has_synced: false,
                has_plain: true,
                synced_lyrics: None,
                plain_lyrics: Some("la la".into()),
                duration_diff_sec: Some(0.0),
            },
            OnlineLyricsCandidate {
                id: 2,
                track_name: "Track".into(),
                artist_name: "Artist".into(),
                album_name: None,
                duration: Some(215.0),
                instrumental: false,
                has_synced: true,
                has_plain: true,
                synced_lyrics: Some("[00:01.00] hi".into()),
                plain_lyrics: Some("hi".into()),
                duration_diff_sec: Some(15.0),
            },
            OnlineLyricsCandidate {
                id: 3,
                track_name: "Track".into(),
                artist_name: "Artist".into(),
                album_name: None,
                duration: Some(202.0),
                instrumental: false,
                has_synced: true,
                has_plain: true,
                synced_lyrics: Some("[00:01.00] hi".into()),
                plain_lyrics: Some("hi".into()),
                duration_diff_sec: Some(2.0),
            },
        ];
        rank_online_candidates(&mut items);
        assert_eq!(items[0].id, 3);
        assert_eq!(items[1].id, 2);
        assert_eq!(items[2].id, 1);
    }
}
