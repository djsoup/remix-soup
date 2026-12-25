use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::paths::{home_dir, normalize_path_str};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredVdjSlider {
    pub index: usize,
    pub label: String,
    pub default_value: i32,
    pub format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredVdjButton {
    pub index: usize,
    pub label: String,
    pub default_on: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredVdjVideoFx {
    pub id: String,
    pub vdj_name: String,
    pub label: String,
    pub dll_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ini_path: Option<String>,
    pub sliders: Vec<DiscoveredVdjSlider>,
    pub buttons: Vec<DiscoveredVdjButton>,
}

fn guess_slider_format(label: &str) -> &'static str {
    let lower = label.to_lowercase();
    let hue_re = Regex::new(r"\b(?:hue|color|angle|phase)\b").unwrap();
    let excl_re = Regex::new(r"\b(?:range|crush|pop|boost)\b").unwrap();
    if hue_re.is_match(&lower) && !excl_re.is_match(&lower) {
        return "degrees";
    }
    if lower.contains("brightness") {
        return "bipolar-percent";
    }
    "percent"
}

pub fn slugify_plugin_id(name: &str) -> String {
    let re = Regex::new(r"[^a-z0-9]+").unwrap();
    let lower = name.to_lowercase();
    let slug = re.replace_all(&lower, "_");
    let trimmed = slug.trim_matches('_');
    format!("plugin_{trimmed}")
}

/// Parses a VirtualDJ plugin `.ini` `[autoparams]` section into 1-based sliders (`video_fx_slider 1..N`)
/// and 1-based switches/buttons (`video_fx_button 1..M`).
pub fn parse_vdj_plugin_ini(ini_content: &str) -> (Vec<DiscoveredVdjSlider>, Vec<DiscoveredVdjButton>) {
    let slider_re = Regex::new(r"(?i)^Slider\s+(.+?)\s+(\d+)$").unwrap();
    let button_re = Regex::new(r"(?i)^(?:Switch|Button|Radio)\s+(.+?)\s+(\d+)$").unwrap();

    let mut sliders_by_id: BTreeMap<u32, (String, f64)> = BTreeMap::new();
    let mut buttons_by_id: BTreeMap<u32, (String, f64)> = BTreeMap::new();

    for raw_line in ini_content.replace("\r\n", "\n").lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('[') || line.starts_with(';') || line.starts_with('#') {
            continue;
        }
        let Some((key, val_str)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim();
        let val_str = val_str.trim();

        if let Some(caps) = slider_re.captures(key) {
            if let (Ok(param_id), Ok(raw_val)) = (caps[2].parse::<u32>(), val_str.parse::<f64>()) {
                if raw_val.is_finite() {
                    sliders_by_id.insert(param_id, (caps[1].trim().to_string(), raw_val));
                }
            }
            continue;
        }

        if let Some(caps) = button_re.captures(key) {
            if let (Ok(param_id), Ok(raw_val)) = (caps[2].parse::<u32>(), val_str.parse::<f64>()) {
                if raw_val.is_finite() {
                    buttons_by_id.insert(param_id, (caps[1].trim().to_string(), raw_val));
                }
            }
        }
    }

    let sliders = sliders_by_id
        .into_iter()
        .enumerate()
        .map(|(idx, (_, (label, raw_val)))| {
            let pct = ((raw_val / 4095.0) * 100.0).round().clamp(0.0, 100.0) as i32;
            let format = guess_slider_format(&label).to_string();
            DiscoveredVdjSlider {
                index: idx + 1,
                label,
                default_value: pct,
                format,
            }
        })
        .collect();

    let buttons = buttons_by_id
        .into_iter()
        .enumerate()
        .map(|(idx, (_, (label, raw_val)))| DiscoveredVdjButton {
            index: idx + 1,
            label,
            default_on: raw_val >= 1.0,
        })
        .collect();

    (sliders, buttons)
}

fn candidate_plugin_dirs() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Some(h) = home_dir() {
        roots.push(h.join("OneDrive").join("Documents").join("VirtualDJ"));
        roots.push(h.join("Documents").join("VirtualDJ"));
        roots.push(h.join("VirtualDJ"));
        #[cfg(target_os = "macos")]
        roots.push(h.join("Library").join("Application Support").join("VirtualDJ"));
    }
    #[cfg(target_os = "windows")]
    {
        roots.push(PathBuf::from("D:\\VirtualDJ"));
        roots.push(PathBuf::from("C:\\Program Files\\VirtualDJ"));
    }

    let mut seen = HashSet::new();
    let mut dirs = Vec::new();
    for root in roots {
        for sub in [
            Path::new("Plugins64").join("VideoEffect"),
            Path::new("Plugins").join("VideoEffect"),
        ] {
            let full = root.join(sub);
            if full.is_dir() {
                let norm = normalize_path_str(&full.to_string_lossy());
                if seen.insert(norm.to_lowercase()) {
                    dirs.push(PathBuf::from(norm));
                }
            }
        }
    }
    dirs
}

/// Scans VirtualDJ's `Plugins64/VideoEffect` (and `Plugins/VideoEffect`) folders read-only
/// and returns every installed custom Video FX plugin along with parsed `.ini` sliders & buttons.
pub fn discover_installed_vdj_video_fx() -> Vec<DiscoveredVdjVideoFx> {
    let mut seen: HashMap<String, DiscoveredVdjVideoFx> = HashMap::new();

    for dir in candidate_plugin_dirs() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().to_string();
            let lower_name = file_name.to_lowercase();

            let base_opt = if path.is_file() && lower_name.ends_with(".dll") {
                Some(file_name[..file_name.len() - 4].trim().to_string())
            } else if cfg!(target_os = "macos")
                && (lower_name.ends_with(".bundle") || lower_name.ends_with(".dylib"))
            {
                let strip_len = if lower_name.ends_with(".bundle") { 7 } else { 6 };
                Some(file_name[..file_name.len() - strip_len].trim().to_string())
            } else {
                None
            };

            let Some(base_name) = base_opt else {
                continue;
            };
            if base_name.is_empty() {
                continue;
            }
            let key = base_name.to_lowercase();
            if seen.contains_key(&key) {
                continue;
            }

            let ini_candidate = dir.join(format!("{base_name}.ini"));
            let mut ini_path = None;
            let mut sliders = Vec::new();
            let mut buttons = Vec::new();

            if ini_candidate.is_file() {
                if let Ok(ini_raw) = fs::read_to_string(&ini_candidate) {
                    ini_path = Some(ini_candidate.to_string_lossy().to_string());
                    let parsed = parse_vdj_plugin_ini(&ini_raw);
                    sliders = parsed.0;
                    buttons = parsed.1;
                }
            }

            seen.insert(
                key,
                DiscoveredVdjVideoFx {
                    id: slugify_plugin_id(&base_name),
                    vdj_name: base_name.clone(),
                    label: base_name,
                    dll_path: path.to_string_lossy().to_string(),
                    ini_path,
                    sliders,
                    buttons,
                },
            );
        }
    }

    let mut out: Vec<DiscoveredVdjVideoFx> = seen.into_values().collect();
    out.sort_by(|a, b| a.label.to_lowercase().cmp(&b.label.to_lowercase()));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_plugin_ini_sliders_and_buttons() {
        let ini = r#"
[autoparams]
; comment line
Slider Wet/Dry 1=4095
Slider Target Hue 3=2048
Slider Brightness 5=1024
Switch Shockwave 9=1
Radio Auto Beat 10=0
"#;
        let (sliders, buttons) = parse_vdj_plugin_ini(ini);
        assert_eq!(sliders.len(), 3);
        assert_eq!(sliders[0].index, 1);
        assert_eq!(sliders[0].default_value, 100);
        assert_eq!(sliders[1].format, "degrees");
        assert_eq!(sliders[1].default_value, 50);
        assert_eq!(sliders[2].format, "bipolar-percent");

        assert_eq!(buttons.len(), 2);
        assert_eq!(buttons[0].index, 1);
        assert_eq!(buttons[0].label, "Shockwave");
        assert!(buttons[0].default_on);
        assert!(!buttons[1].default_on);
    }

    #[test]
    fn slugifies_plugin_ids() {
        assert_eq!(slugify_plugin_id("Boombastic"), "plugin_boombastic");
        assert_eq!(slugify_plugin_id("LGM-XPANDER v2"), "plugin_lgm_xpander_v2");
    }
}
