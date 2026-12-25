import fs from 'fs';
import os from 'os';
import path from 'path';

export interface DiscoveredVdjSlider {
  /** 1-based VirtualDJ `video_fx_slider` index */
  index: number;
  label: string;
  /** Default percentage 0..100 converted from VirtualDJ's 0..4095 .ini scale */
  defaultValue: number;
  format: 'percent' | 'degrees' | 'off-percent' | 'bipolar-percent';
}

export interface DiscoveredVdjButton {
  /** 1-based VirtualDJ `video_fx_button` index */
  index: number;
  label: string;
  defaultOn: boolean;
}

export interface DiscoveredVdjVideoFx {
  /** Stable lowercase slug id (e.g. "plugin_boombastic", "plugin_soup") */
  id: string;
  /** Exact plugin name used in `video_fx_select '<name>'` (DLL basename without .dll) */
  vdjName: string;
  /** Human display label */
  label: string;
  /** Full path to the discovered .dll file */
  dllPath: string;
  /** Path to companion .ini file if present */
  iniPath?: string;
  /** Ordered 1-based sliders parsed from the plugin's .ini file */
  sliders: DiscoveredVdjSlider[];
  /** Ordered 1-based switches/buttons parsed from the plugin's .ini file */
  buttons: DiscoveredVdjButton[];
}

function guessSliderFormat(label: string): DiscoveredVdjSlider['format'] {
  const lower = label.toLowerCase();
  if (/\b(?:hue|color|angle|phase)\b/.test(lower) && !/\b(?:range|crush|pop|boost)\b/.test(lower)) {
    return 'degrees';
  }
  if (/\bbrightness\b/.test(lower)) {
    return 'bipolar-percent';
  }
  return 'percent';
}

/**
 * Parses a VirtualDJ plugin `.ini` `[autoparams]` section into 1-based sliders (`video_fx_slider 1..N`)
 * and 1-based switches/buttons (`video_fx_button 1..M`).
 *
 * Example `.ini` lines:
 *   Slider Wet/Dry 1=4095
 *   Slider Boom Power 2=2009
 *   Switch Shockwave 9=1
 */
export function parseVdjPluginIni(iniContent: string): {
  sliders: DiscoveredVdjSlider[];
  buttons: DiscoveredVdjButton[];
} {
  const sliderByParamId = new Map<number, { label: string; rawVal: number; order: number }>();
  const buttonByParamId = new Map<number, { label: string; rawVal: number; order: number }>();

  const lines = iniContent.replace(/\r\n/g, '\n').split('\n');
  let order = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('[') || line.startsWith(';') || line.startsWith('#')) {
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const valStr = line.slice(eqIdx + 1).trim();

    // Slider <Label> <ParamId>=<0..4095>
    const sm = /^Slider\s+(.+?)\s+(\d+)$/i.exec(key);
    if (sm) {
      const label = sm[1].trim();
      const paramId = Number(sm[2]);
      const rawVal = Number(valStr);
      if (Number.isInteger(paramId) && Number.isFinite(rawVal)) {
        // Keep the latest occurrence when an older & newer plugin version wrote the same paramId
        sliderByParamId.set(paramId, { label, rawVal, order: order++ });
      }
      continue;
    }

    // Switch / Button / Radio <Label> <ParamId>=<0|1>
    const bm = /^(?:Switch|Button|Radio)\s+(.+?)\s+(\d+)$/i.exec(key);
    if (bm) {
      const label = bm[1].trim();
      const paramId = Number(bm[2]);
      const rawVal = Number(valStr);
      if (Number.isInteger(paramId) && Number.isFinite(rawVal)) {
        buttonByParamId.set(paramId, { label, rawVal, order: order++ });
      }
    }
  }

  // VirtualDJ maps `video_fx_slider 1..N` sequentially across registered sliders sorted by paramId
  const sortedSliders = Array.from(sliderByParamId.entries()).sort((a, b) => a[0] - b[0]);
  const sliders: DiscoveredVdjSlider[] = sortedSliders.map(([, entry], idx) => {
    const pct = Math.max(0, Math.min(100, Math.round((entry.rawVal / 4095) * 100)));
    return {
      index: idx + 1,
      label: entry.label,
      defaultValue: pct,
      format: guessSliderFormat(entry.label),
    };
  });

  // VirtualDJ maps `video_fx_button 1..M` sequentially across registered buttons/switches sorted by paramId
  const sortedButtons = Array.from(buttonByParamId.entries()).sort((a, b) => a[0] - b[0]);
  const buttons: DiscoveredVdjButton[] = sortedButtons.map(([, entry], idx) => ({
    index: idx + 1,
    label: entry.label,
    defaultOn: entry.rawVal >= 1,
  }));

  return { sliders, buttons };
}

function getCandidatePluginDirs(): string[] {
  const home = os.homedir();
  const vdjRoots = [
    path.join(home, 'OneDrive', 'Documents', 'VirtualDJ'),
    path.join(home, 'Documents', 'VirtualDJ'),
    path.join(home, 'VirtualDJ'),
    'D:\\VirtualDJ',
    'C:\\Program Files\\VirtualDJ',
  ];

  const dirs = new Set<string>();
  for (const root of vdjRoots) {
    for (const sub of ['Plugins64\\VideoEffect', 'Plugins\\VideoEffect']) {
      const full = path.join(root, sub);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
          dirs.add(path.normalize(full));
        }
      } catch {
        // ignore inaccessible paths
      }
    }
  }
  return Array.from(dirs);
}

function slugifyPluginId(name: string): string {
  return `plugin_${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')}`;
}

/**
 * Scans VirtualDJ's `Plugins64\VideoEffect` (and `Plugins\VideoEffect`) folders read-only
 * and returns every installed custom Video FX `.dll` along with its parsed `.ini` sliders/switches.
 */
export function discoverInstalledVdjVideoFx(): DiscoveredVdjVideoFx[] {
  const dirs = getCandidatePluginDirs();
  const seen = new Map<string, DiscoveredVdjVideoFx>();

  for (const dir of dirs) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isFile() || !/\.dll$/i.test(entry.name)) continue;
      const baseName = entry.name.replace(/\.dll$/i, '').trim();
      if (!baseName) continue;

      const key = baseName.toLowerCase();
      if (seen.has(key)) continue;

      const dllPath = path.join(dir, entry.name);
      const iniCandidate = path.join(dir, `${baseName}.ini`);
      let iniPath: string | undefined;
      let sliders: DiscoveredVdjSlider[] = [];
      let buttons: DiscoveredVdjButton[] = [];

      try {
        if (fs.existsSync(iniCandidate)) {
          iniPath = iniCandidate;
          const iniRaw = fs.readFileSync(iniCandidate, 'utf8');
          const parsed = parseVdjPluginIni(iniRaw);
          sliders = parsed.sliders;
          buttons = parsed.buttons;
        }
      } catch {
        // ignore unreadable .ini
      }

      seen.set(key, {
        id: slugifyPluginId(baseName),
        vdjName: baseName,
        label: baseName,
        dllPath,
        iniPath,
        sliders,
        buttons,
      });
    }
  }

  return Array.from(seen.values()).sort((a, b) => a.label.localeCompare(b.label));
}
