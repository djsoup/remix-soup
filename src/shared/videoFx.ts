import type {
  InstalledVdjVideoFxPlugin,
  VdjFxScriptSyntax,
  VideoFxActionClip,
  VideoFxPresetId,
} from './types';

export type VdjSliderFormat = 'percent' | 'degrees' | 'off-percent' | 'bipolar-percent';

export interface VideoFxSliderDef {
  /** 1-based VirtualDJ slider index (`video_fx_slider <index> <pct>%`) */
  index: number;
  label: string;
  /** Default percentage 0..100 */
  defaultValue: number;
  format: VdjSliderFormat;
}

export interface VideoFxPresetDef {
  id: VideoFxPresetId;
  label: string;
  vdjName: string;
  color: string;
  /** Categorizes custom/installed VirtualDJ plugins separately from VirtualDJ built-ins */
  category?: 'custom-plugin' | 'builtin';
  /** Ordered list of VirtualDJ effect parameter sliders (1-based index) */
  sliders?: VideoFxSliderDef[];
  defaultSlider?: number;
  sliderLabel?: string;
}

export const VIDEO_FX_PRESETS: VideoFxPresetDef[] = [
  // Custom VirtualDJ Video FX Plugins (auto-enriched from Plugins64\VideoEffect\*.ini at runtime)
  {
    id: 'boombastic',
    label: 'Boombastic',
    vdjName: 'Boombastic',
    color: '#ff5722',
    category: 'custom-plugin',
    defaultSlider: 39,
    sliderLabel: 'Wet/Dry',
    sliders: [
      { index: 1, label: 'Wet/Dry', defaultValue: 39, format: 'percent' },
      { index: 2, label: 'Boom Power', defaultValue: 49, format: 'percent' },
      { index: 3, label: 'Speaker Mode', defaultValue: 91, format: 'percent' },
      { index: 4, label: 'Boom Zoom', defaultValue: 84, format: 'percent' },
      { index: 5, label: 'Speaker Cones', defaultValue: 78, format: 'percent' },
      { index: 6, label: 'Bass Punch', defaultValue: 100, format: 'percent' },
      { index: 7, label: 'Drive Depth', defaultValue: 68, format: 'percent' },
      { index: 8, label: 'Beat Speed', defaultValue: 40, format: 'percent' },
    ],
  },
  {
    id: 'chromatic',
    label: 'Chromatic',
    vdjName: 'Chromatic',
    color: '#e879f9',
    category: 'custom-plugin',
    defaultSlider: 100,
    sliderLabel: 'Wet/Dry',
    sliders: [
      { index: 1, label: 'Wet/Dry', defaultValue: 100, format: 'percent' },
      { index: 2, label: 'Split Amount', defaultValue: 100, format: 'percent' },
      { index: 3, label: 'Dispersion Mode', defaultValue: 99, format: 'percent' },
      { index: 4, label: 'Split Angle', defaultValue: 0, format: 'degrees' },
      { index: 5, label: 'Edge Falloff', defaultValue: 47, format: 'percent' },
      { index: 6, label: 'Color Phase', defaultValue: 0, format: 'degrees' },
      { index: 7, label: 'Beat Depth', defaultValue: 55, format: 'percent' },
      { index: 8, label: 'Beat Speed', defaultValue: 40, format: 'percent' },
    ],
  },
  {
    id: 'colorpop',
    label: 'ColorPop',
    vdjName: 'ColorPop',
    color: '#f43f5e',
    category: 'custom-plugin',
    defaultSlider: 100,
    sliderLabel: 'Wet/Dry',
    sliders: [
      { index: 1, label: 'Wet/Dry', defaultValue: 100, format: 'percent' },
      { index: 2, label: 'Mode', defaultValue: 0, format: 'percent' },
      { index: 3, label: 'Target Hue 1', defaultValue: 10, format: 'degrees' },
      { index: 4, label: 'Target Hue 2', defaultValue: 96, format: 'degrees' },
      { index: 5, label: 'Hue Range', defaultValue: 62, format: 'percent' },
      { index: 6, label: 'Sat Threshold', defaultValue: 71, format: 'percent' },
      { index: 7, label: 'Edge Softness', defaultValue: 100, format: 'percent' },
      { index: 8, label: 'Pop Boost', defaultValue: 64, format: 'percent' },
      { index: 9, label: 'B&W Contrast', defaultValue: 100, format: 'percent' },
      { index: 10, label: 'Beat Speed', defaultValue: 34, format: 'percent' },
    ],
  },
  {
    id: 'frostbite',
    label: 'Frostbite',
    vdjName: 'Frostbite',
    color: '#38bdf8',
    category: 'custom-plugin',
    defaultSlider: 100,
    sliderLabel: 'Wet/Dry',
    sliders: [
      { index: 1, label: 'Wet/Dry', defaultValue: 100, format: 'percent' },
      { index: 2, label: 'Freeze Level', defaultValue: 38, format: 'percent' },
      { index: 3, label: 'Ice Mode', defaultValue: 100, format: 'percent' },
      { index: 4, label: 'Crystals', defaultValue: 31, format: 'percent' },
      { index: 5, label: 'Frost Blur', defaultValue: 100, format: 'percent' },
      { index: 6, label: 'Arctic Chill', defaultValue: 26, format: 'percent' },
      { index: 7, label: 'Beat Depth', defaultValue: 64, format: 'percent' },
      { index: 8, label: 'Beat Speed', defaultValue: 80, format: 'percent' },
    ],
  },
  {
    id: 'heatwave',
    label: 'HeatWave',
    vdjName: 'HeatWave',
    color: '#f97316',
    category: 'custom-plugin',
    defaultSlider: 100,
    sliderLabel: 'Wet/Dry',
    sliders: [
      { index: 1, label: 'Wet/Dry', defaultValue: 100, format: 'percent' },
      { index: 2, label: 'Heat Intensity', defaultValue: 47, format: 'percent' },
      { index: 3, label: 'Wave Mode', defaultValue: 0, format: 'percent' },
      { index: 4, label: 'Wave Scale', defaultValue: 40, format: 'percent' },
      { index: 5, label: 'Flow Speed', defaultValue: 45, format: 'percent' },
      { index: 6, label: 'Heat Haze', defaultValue: 38, format: 'percent' },
      { index: 7, label: 'Beat Depth', defaultValue: 55, format: 'percent' },
      { index: 8, label: 'Beat Speed', defaultValue: 40, format: 'percent' },
    ],
  },
  {
    id: 'pixelize',
    label: 'Pixelize',
    vdjName: 'Pixelize',
    color: '#22c55e',
    category: 'custom-plugin',
    defaultSlider: 45,
    sliderLabel: 'Wet/Dry',
    sliders: [
      { index: 1, label: 'Wet/Dry', defaultValue: 45, format: 'percent' },
      { index: 2, label: 'Pixel Size', defaultValue: 45, format: 'percent' },
      { index: 3, label: 'Shape Mode', defaultValue: 66, format: 'percent' },
      { index: 4, label: 'Aspect Ratio', defaultValue: 50, format: 'percent' },
      { index: 5, label: 'Grid Border', defaultValue: 70, format: 'percent' },
      { index: 6, label: 'Color Crush', defaultValue: 0, format: 'percent' },
      { index: 7, label: 'Beat Depth', defaultValue: 89, format: 'percent' },
      { index: 8, label: 'Beat Speed', defaultValue: 40, format: 'percent' },
    ],
  },
  {
    id: 'retrovision',
    label: 'RetroVision',
    vdjName: 'RetroVision',
    color: '#eab308',
    category: 'custom-plugin',
    defaultSlider: 100,
    sliderLabel: 'Wet/Dry',
    sliders: [
      { index: 1, label: 'Wet/Dry', defaultValue: 100, format: 'percent' },
      { index: 2, label: 'Glitch Amount', defaultValue: 45, format: 'percent' },
      { index: 3, label: 'Retro Mode', defaultValue: 0, format: 'percent' },
      { index: 4, label: 'Scanlines', defaultValue: 50, format: 'percent' },
      { index: 5, label: 'Chroma Bleed', defaultValue: 45, format: 'percent' },
      { index: 6, label: 'Tape Static', defaultValue: 30, format: 'percent' },
      { index: 7, label: 'Beat Depth', defaultValue: 55, format: 'percent' },
      { index: 8, label: 'Beat Speed', defaultValue: 40, format: 'percent' },
    ],
  },
  {
    id: 'soup',
    label: 'Soup',
    vdjName: 'Soup',
    color: '#fb923c',
    category: 'custom-plugin',
    defaultSlider: 100,
    sliderLabel: 'Wet/Dry',
    sliders: [
      { index: 1, label: 'Wet/Dry', defaultValue: 100, format: 'percent' },
      { index: 2, label: 'Soup Depth', defaultValue: 23, format: 'percent' },
      { index: 3, label: 'Soup Mode', defaultValue: 100, format: 'percent' },
      { index: 4, label: 'Fluid Scale', defaultValue: 59, format: 'percent' },
      { index: 5, label: 'Stir Speed', defaultValue: 21, format: 'percent' },
      { index: 6, label: 'Wet Gloss', defaultValue: 45, format: 'percent' },
      { index: 7, label: 'Beat Depth', defaultValue: 55, format: 'percent' },
      { index: 8, label: 'Beat Speed', defaultValue: 40, format: 'percent' },
    ],
  },

  // Built-in VirtualDJ Video FX
  {
    id: 'colorize',
    label: 'Colorize',
    vdjName: 'colorize',
    color: '#ec4899',
    category: 'builtin',
    defaultSlider: 50,
    sliderLabel: 'Color',
    sliders: [
      { index: 1, label: 'Color', defaultValue: 50, format: 'degrees' },
      { index: 2, label: 'Strength', defaultValue: 100, format: 'percent' },
      { index: 3, label: 'Saturation', defaultValue: 100, format: 'percent' },
      { index: 4, label: 'Speed', defaultValue: 0, format: 'off-percent' },
      { index: 5, label: 'Brightness', defaultValue: 50, format: 'bipolar-percent' },
    ],
  },
  {
    id: 'negative',
    label: 'Negative',
    vdjName: 'negative',
    color: '#06b6d4',
  },
  {
    id: 'strobe',
    label: 'Strobe',
    vdjName: 'strobe',
    color: '#facc15',
    defaultSlider: 48,
    sliderLabel: 'Length',
    sliders: [
      { index: 1, label: 'Length', defaultValue: 48, format: 'percent' },
      { index: 2, label: 'Blackout', defaultValue: 0, format: 'percent' },
    ],
  },
  {
    id: 'blur',
    label: 'Blur',
    vdjName: 'blur',
    color: '#60a5fa',
    defaultSlider: 47,
    sliderLabel: 'Strength',
    sliders: [{ index: 1, label: 'Strength', defaultValue: 47, format: 'percent' }],
  },
  {
    id: 'boom',
    label: 'Boom Auto',
    vdjName: 'boom auto',
    color: '#fb923c',
    defaultSlider: 27,
    sliderLabel: 'Speed',
    sliders: [
      { index: 1, label: 'Speed', defaultValue: 27, format: 'percent' },
      { index: 2, label: 'Depth', defaultValue: 40, format: 'percent' },
    ],
  },
  {
    id: 'shake',
    label: 'Shake',
    vdjName: 'shake',
    color: '#f97316',
    defaultSlider: 42,
    sliderLabel: 'Amount',
    sliders: [
      { index: 1, label: 'Amount', defaultValue: 42, format: 'percent' },
      { index: 2, label: 'Frequency', defaultValue: 0, format: 'percent' },
    ],
  },
  {
    id: 'blur_bars',
    label: 'Blur Black Bars',
    vdjName: 'blur black bars',
    color: '#38bdf8',
    defaultSlider: 100,
    sliderLabel: 'Strength',
    sliders: [{ index: 1, label: 'Strength', defaultValue: 100, format: 'percent' }],
  },
  {
    id: 'video_rotation',
    label: 'Video Rotation',
    vdjName: 'VideoRotation',
    color: '#c084fc',
    defaultSlider: 100,
    sliderLabel: 'Transparency',
    sliders: [
      { index: 1, label: 'Transparency', defaultValue: 100, format: 'percent' },
      { index: 2, label: 'Zoom', defaultValue: 0, format: 'percent' },
      { index: 3, label: 'Speed', defaultValue: 8, format: 'percent' },
      { index: 4, label: 'Background Color', defaultValue: 25, format: 'degrees' },
    ],
  },
  {
    id: 'sepia',
    label: 'Sepia',
    vdjName: 'sepia',
    color: '#d97706',
    defaultSlider: 100,
    sliderLabel: 'Strength',
    sliders: [{ index: 1, label: 'Strength', defaultValue: 100, format: 'percent' }],
  },
  {
    id: 'solarize',
    label: 'Solarize',
    vdjName: 'solarize',
    color: '#f43f5e',
    defaultSlider: 50,
    sliderLabel: 'Threshold',
    sliders: [{ index: 1, label: 'Threshold', defaultValue: 50, format: 'percent' }],
  },
  {
    id: 'mirror',
    label: 'Mirror',
    vdjName: 'mirror',
    color: '#a78bfa',
  },
  {
    id: 'custom',
    label: 'Custom FX',
    vdjName: 'colorize',
    color: '#34d399',
  },
];

const DYNAMIC_PLUGIN_COLORS = [
  '#14b8a6',
  '#f59e0b',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#fb7185',
  '#38bdf8',
];

function hashPluginColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return DYNAMIC_PLUGIN_COLORS[h % DYNAMIC_PLUGIN_COLORS.length];
}

// Runtime registry of dynamically discovered VirtualDJ Plugins64\VideoEffect\*.dll plugins
let mergedVideoFxPresets: VideoFxPresetDef[] = [...VIDEO_FX_PRESETS];

/**
 * Merges installed VirtualDJ Video FX plugins (from `Plugins64\VideoEffect\*.dll` + `.ini`)
 * into the active preset registry:
 * - Updates matching built-in/custom presets with live `.ini` slider defaults if available
 * - Registers any additional/newly-created `.dll` plugins automatically so they show up immediately!
 */
export function registerInstalledVideoFxPlugins(
  plugins: InstalledVdjVideoFxPlugin[]
): VideoFxPresetDef[] {
  const byLowerName = new Map<string, InstalledVdjVideoFxPlugin>();
  for (const p of plugins) {
    byLowerName.set(p.vdjName.toLowerCase(), p);
  }

  const consumed = new Set<string>();
  const updatedStatic: VideoFxPresetDef[] = VIDEO_FX_PRESETS.map((preset) => {
    const match = byLowerName.get(preset.vdjName.toLowerCase());
    if (!match) return preset;
    consumed.add(match.vdjName.toLowerCase());
    const sliders =
      match.sliders && match.sliders.length > 0 ? match.sliders : preset.sliders;
    return {
      ...preset,
      category: 'custom-plugin',
      sliders,
      defaultSlider: sliders?.[0]?.defaultValue ?? preset.defaultSlider,
      sliderLabel: sliders?.[0]?.label ?? preset.sliderLabel,
    };
  });

  const extraDiscovered: VideoFxPresetDef[] = [];
  for (const p of plugins) {
    if (consumed.has(p.vdjName.toLowerCase())) continue;
    extraDiscovered.push({
      id: p.id,
      label: p.label,
      vdjName: p.vdjName,
      color: hashPluginColor(p.vdjName),
      category: 'custom-plugin',
      sliders: p.sliders.length > 0 ? p.sliders : undefined,
      defaultSlider: p.sliders[0]?.defaultValue,
      sliderLabel: p.sliders[0]?.label,
    });
  }

  // Put all custom/installed plugins at the top (alphabetical), followed by built-in VirtualDJ FX
  const customPlugins = [
    ...updatedStatic.filter((p) => p.category === 'custom-plugin'),
    ...extraDiscovered,
  ].sort((a, b) => a.label.localeCompare(b.label));
  const builtIns = updatedStatic.filter((p) => p.category !== 'custom-plugin');

  mergedVideoFxPresets = [...customPlugins, ...builtIns];
  return mergedVideoFxPresets;
}

export function getAllVideoFxPresets(): VideoFxPresetDef[] {
  return mergedVideoFxPresets;
}

export function getVideoFxPreset(id: VideoFxPresetId): VideoFxPresetDef {
  return (
    mergedVideoFxPresets.find((p) => p.id === id) ??
    VIDEO_FX_PRESETS.find((p) => p.id === id) ??
    mergedVideoFxPresets[0]
  );
}

export function getDefaultSlidersForPreset(
  id: VideoFxPresetId
): Record<number, number> | undefined {
  const def = getVideoFxPreset(id);
  if (!def.sliders || def.sliders.length === 0) return undefined;
  const map: Record<number, number> = {};
  for (const s of def.sliders) {
    map[s.index] = s.defaultValue;
  }
  return map;
}

export function formatVdjSliderDisplay(def: VideoFxSliderDef, pctValue: number): string {
  const v = Math.max(0, Math.min(100, pctValue));
  switch (def.format) {
    case 'degrees':
      return `${Math.round((v / 100) * 360)}°`;
    case 'off-percent':
      return v <= 0 ? 'OFF' : `${Math.round(v)}%`;
    case 'bipolar-percent': {
      const signed = Math.round((v - 50) * 2);
      if (signed > 0) return `+${signed}%`;
      return `${signed}%`;
    }
    case 'percent':
    default:
      return `${Math.round(v)}%`;
  }
}

/**
 * Returns the active slider map (1-based index -> 0..100%) for a VideoFxActionClip,
 * combining `clip.sliders` with legacy `clip.sliderValue` cleanly.
 */
export function getEffectiveFxSliders(clip: VideoFxActionClip): Record<number, number> {
  const out: Record<number, number> = {};
  if (clip.sliders) {
    for (const [k, v] of Object.entries(clip.sliders)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 1 && Number.isFinite(v)) {
        out[idx] = Math.max(0, Math.min(100, Math.round(v)));
      }
    }
  }
  if (
    out[1] === undefined &&
    clip.sliderValue !== undefined &&
    Number.isFinite(clip.sliderValue)
  ) {
    out[1] = Math.max(0, Math.min(100, Math.round(clip.sliderValue)));
  }
  return out;
}

export function buildVdjFxActionStrings(clip: VideoFxActionClip): {
  onAction: string;
  offAction: string;
} {
  const safeName = clip.vdjName.replace(/'/g, '').trim() || 'colorize';

  if (clip.syntax === 'custom') {
    return {
      onAction:
        clip.customOnAction?.trim() || `video_fx_select '${safeName}' & video_fx on`,
      offAction:
        clip.customOffAction?.trim() || `video_fx_select '${safeName}' & video_fx off`,
    };
  }

  const sliderMap = getEffectiveFxSliders(clip);
  const sliderIndices = Object.keys(sliderMap)
    .map(Number)
    .sort((a, b) => a - b);

  if (clip.syntax === 'effect_active') {
    const sliderParts = sliderIndices
      .map((idx) => ` & effect_slider '${safeName}' ${idx} ${sliderMap[idx]}%`)
      .join('');
    return {
      onAction: `effect_active '${safeName}' on${sliderParts}`,
      offAction: `effect_active '${safeName}' off`,
    };
  }

  // Default: VirtualDJ native Video FX commands (`video_fx_select`, `video_fx`, `video_fx_slider`)
  const videoSliderParts = sliderIndices
    .map((idx) => ` & video_fx_slider ${idx} ${sliderMap[idx]}%`)
    .join('');
  return {
    onAction: `video_fx_select '${safeName}' & video_fx on${videoSliderParts}`,
    offAction: `video_fx_select '${safeName}' & video_fx off`,
  };
}

/**
 * Parses a VirtualDJ Action POI string back into a Video FX On/Off signal if it matches
 * known `video_fx_select` / `video_fx` or `effect_active` VDJScript commands,
 * capturing all numbered sliders (`1`, `2`, `3`, `4`, `5`, ...).
 */
export function parseVdjFxActionString(action: string): {
  vdjName: string;
  state: 'on' | 'off';
  syntax: VdjFxScriptSyntax;
  sliderValue?: number;
  sliders?: Record<number, number>;
} | null {
  const trimmed = action.trim();

  const sliders: Record<number, number> = {};
  const sliderRe =
    /(?:video_fx_slider\s+(\d+)|effect_slider\s+['"][^'"]+['"]\s+(\d+))\s+(\d+(?:\.\d+)?)%/gi;
  let sm: RegExpExecArray | null;
  while ((sm = sliderRe.exec(trimmed)) !== null) {
    const idx = Number(sm[1] ?? sm[2]);
    const val = Number(sm[3]);
    if (Number.isInteger(idx) && idx >= 1 && Number.isFinite(val)) {
      sliders[idx] = Math.max(0, Math.min(100, Math.round(val)));
    }
  }
  const hasSliders = Object.keys(sliders).length > 0;
  const sliderValue = sliders[1];

  const vfs = /^video_fx_select\s+['"]([^'"]+)['"]\s*&\s*video_fx\s+(on|off)\b/i.exec(
    trimmed
  );
  if (vfs) {
    return {
      vdjName: vfs[1].trim(),
      state: vfs[2].toLowerCase() as 'on' | 'off',
      syntax: 'video_fx_select',
      sliderValue,
      sliders: hasSliders ? sliders : undefined,
    };
  }

  const ea = /^effect_active\s+['"]([^'"]+)['"]\s+(on|off)\b/i.exec(trimmed);
  if (ea) {
    return {
      vdjName: ea[1].trim(),
      state: ea[2].toLowerCase() as 'on' | 'off',
      syntax: 'effect_active',
      sliderValue,
      sliders: hasSliders ? sliders : undefined,
    };
  }

  return null;
}

export function matchPresetFromVdjName(vdjName: string): VideoFxPresetId {
  const lower = vdjName.toLowerCase().trim();
  for (const p of mergedVideoFxPresets) {
    if (p.id === 'custom') continue;
    if (p.vdjName.toLowerCase() === lower || p.label.toLowerCase() === lower) {
      return p.id;
    }
  }
  if (lower === 'boom' || lower === 'boomauto' || lower === 'boom auto') return 'boom';
  if (lower === 'video rotation' || lower === 'videorotation') return 'video_rotation';
  return 'custom';
}

/**
 * Computes live CSS filter + transform preview style for all active Video FX clips at `time`.
 */
export function computeLiveVideoFxStyle(
  activeFx: VideoFxActionClip[],
  currentTime: number,
  beatDuration: number
): { filter: string; transform: string } {
  if (activeFx.length === 0) return { filter: 'none', transform: 'none' };

  const filters: string[] = [];
  const transforms: string[] = [];

  for (const fx of activeFx) {
    const s = getEffectiveFxSliders(fx);
    switch (fx.preset) {
      case 'negative':
        filters.push('invert(100%)');
        break;
      case 'colorize': {
        const colorPct = s[1] ?? 50;
        const strengthPct = s[2] ?? 100;
        const satPct = s[3] ?? 100;
        const speedPct = s[4] ?? 0;
        const brightPct = s[5] ?? 50;

        // Colorize hue (0..360 deg), animated continuously when Speed > 0
        const baseHue = (colorPct / 100) * 360;
        const speedCyclesPerSec = speedPct > 0 ? (speedPct / 100) * 1.5 : 0;
        const hueDeg = Math.round((baseHue + currentTime * speedCyclesPerSec * 360) % 360);

        // Strength controls tint amount (sepia + hue-rotate blend)
        const sepiaAmt = Math.round(strengthPct);
        // Saturation scales from 0% (desaturated) up to vibrant tint at 100%
        const satScale =
          strengthPct > 0
            ? Math.round((satPct / 100) * (100 + (strengthPct / 100) * 320))
            : Math.round(satPct);
        // Brightness is bipolar: 50% -> 100% (0%), 0% -> 15% (-100%), 100% -> 200% (+100%)
        const brightCss = Math.max(15, Math.round(100 + (brightPct - 50) * 2));

        if (sepiaAmt > 0) {
          filters.push(`sepia(${sepiaAmt}%) saturate(${satScale}%) hue-rotate(${hueDeg}deg)`);
        } else if (satPct !== 100) {
          filters.push(`saturate(${Math.round(satPct)}%)`);
        }
        if (brightCss !== 100) {
          filters.push(`brightness(${brightCss}%)`);
        }
        break;
      }
      case 'sepia': {
        const amt = s[1] ?? 100;
        filters.push(`sepia(${amt}%) contrast(105%)`);
        break;
      }
      case 'blur': {
        const px = ((s[1] ?? 47) / 100) * 14;
        filters.push(`blur(${px.toFixed(1)}px)`);
        break;
      }
      case 'blur_bars': {
        const px = ((s[1] ?? 100) / 100) * 3;
        if (px > 0.2) filters.push(`contrast(104%) saturate(108%)`);
        break;
      }
      case 'solarize': {
        const thresh = s[1] ?? 50;
        const inv = Math.round(55 + (thresh / 100) * 45);
        const contrast = Math.round(135 + (thresh / 100) * 70);
        filters.push(`invert(${inv}%) contrast(${contrast}%) saturate(180%)`);
        break;
      }
      case 'strobe': {
        const lenPct = s[1] ?? 48;
        const blackoutPct = s[2] ?? 0;
        // Higher length = slower strobe period (0.125 beats -> 2 beats)
        const beatsPerCycle = 0.125 + (lenPct / 100) * 1.875;
        const period = (beatDuration > 0 ? beatDuration : 0.5) * beatsPerCycle;
        const phase = (currentTime % period) / period;
        // Blackout slider shifts duty cycle toward darker frames
        const darkThreshold = 0.35 + (blackoutPct / 100) * 0.55;
        const isDark = phase < darkThreshold;
        filters.push(
          isDark
            ? `brightness(${Math.max(5, Math.round(38 - (blackoutPct / 100) * 33))}%)`
            : 'brightness(185%) contrast(125%)'
        );
        break;
      }
      case 'mirror':
        transforms.push('scaleX(-1)');
        break;
      case 'boom': {
        const speedPct = s[1] ?? 27;
        const depthPct = s[2] ?? 40;
        const rateMult = 0.5 + (speedPct / 100) * 3.5;
        const period = (beatDuration > 0 ? beatDuration : 0.5) / rateMult;
        const beat = (currentTime % period) / period;
        const maxBoost = (depthPct / 100) * 0.32;
        const scale = 1 + Math.max(0, 1 - beat * 3.2) * maxBoost;
        transforms.push(`scale(${scale.toFixed(3)})`);
        break;
      }
      case 'shake': {
        const amtPct = s[1] ?? 42;
        const freqPct = s[2] ?? 0;
        const hz = 6 + (freqPct / 100) * 24;
        const ampPx = (amtPct / 100) * 18;
        const dx = Math.sin(currentTime * hz * Math.PI * 2) * ampPx;
        const dy = Math.cos(currentTime * hz * Math.PI * 2 * 1.37) * ampPx * 0.75;
        const rot = Math.sin(currentTime * hz * Math.PI * 1.7) * (amtPct / 100) * 3.5;
        transforms.push(
          `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${(1 + (amtPct / 100) * 0.08).toFixed(3)})`
        );
        break;
      }
      case 'video_rotation': {
        const zoomPct = s[2] ?? 0;
        const speedPct = s[3] ?? 8;
        const degPerSec = (speedPct / 100) * 360;
        const angle = (currentTime * degPerSec) % 360;
        const scale = Math.max(0.35, 1 - (zoomPct / 100) * 0.55);
        transforms.push(`rotate(${angle.toFixed(1)}deg) scale(${scale.toFixed(3)})`);
        break;
      }
      case 'boombastic': {
        const wet = (s[1] ?? 50) / 100;
        const power = (s[2] ?? 50) / 100;
        const zoom = (s[4] ?? 80) / 100;
        const period = beatDuration > 0 ? beatDuration : 0.5;
        const beat = (currentTime % period) / period;
        const pulse = Math.max(0, 1 - beat * 3.5) * wet * power;
        transforms.push(`scale(${(1 + pulse * zoom * 0.28).toFixed(3)})`);
        filters.push(`contrast(${Math.round(100 + pulse * 35)}%) saturate(${Math.round(100 + pulse * 45)}%)`);
        break;
      }
      case 'chromatic': {
        const wet = (s[1] ?? 100) / 100;
        const split = ((s[2] ?? 60) / 100) * wet * 7;
        const phaseDeg = ((s[6] ?? 0) / 100) * 360;
        filters.push(
          `drop-shadow(${split.toFixed(1)}px 0 0 rgba(255,0,90,${(0.65 * wet).toFixed(2)})) drop-shadow(${(-split).toFixed(1)}px 0 0 rgba(0,220,255,${(0.65 * wet).toFixed(2)})) hue-rotate(${Math.round(phaseDeg)}deg)`
        );
        break;
      }
      case 'colorpop': {
        const wet = (s[1] ?? 100) / 100;
        const popBoost = (s[8] ?? 64) / 100;
        const bwContrast = (s[9] ?? 100) / 100;
        filters.push(
          `contrast(${Math.round(100 + wet * bwContrast * 45)}%) saturate(${Math.round(100 + wet * popBoost * 110)}%)`
        );
        break;
      }
      case 'frostbite': {
        const wet = (s[1] ?? 100) / 100;
        const freeze = (s[2] ?? 38) / 100;
        const blurPx = ((s[5] ?? 50) / 100) * wet * 2.5;
        filters.push(
          `hue-rotate(${Math.round(185 * wet)}deg) saturate(${Math.round(100 + freeze * 60)}%) brightness(${Math.round(100 + wet * 18)}%) contrast(${Math.round(100 + freeze * 25)}%) blur(${blurPx.toFixed(1)}px)`
        );
        break;
      }
      case 'heatwave': {
        const wet = (s[1] ?? 100) / 100;
        const heat = (s[2] ?? 47) / 100;
        const speed = 2 + ((s[5] ?? 45) / 100) * 8;
        const skew = Math.sin(currentTime * speed) * wet * heat * 3.5;
        filters.push(
          `sepia(${Math.round(wet * heat * 75)}%) saturate(${Math.round(100 + wet * heat * 160)}%) contrast(${Math.round(100 + wet * heat * 25)}%)`
        );
        transforms.push(`skewX(${skew.toFixed(2)}deg)`);
        break;
      }
      case 'pixelize': {
        const wet = (s[1] ?? 45) / 100;
        const crush = (s[6] ?? 0) / 100;
        filters.push(
          `contrast(${Math.round(100 + wet * (35 + crush * 60))}%) saturate(${Math.round(100 + wet * 25)}%)`
        );
        break;
      }
      case 'retrovision': {
        const wet = (s[1] ?? 100) / 100;
        const glitch = (s[2] ?? 45) / 100;
        const jitterX = Math.sin(currentTime * 37) * wet * glitch * 4;
        filters.push(
          `sepia(${Math.round(wet * 35)}%) contrast(${Math.round(100 + wet * 30)}%) saturate(${Math.round(100 + wet * 35)}%)`
        );
        if (Math.abs(jitterX) > 0.2) {
          transforms.push(`translateX(${jitterX.toFixed(1)}px)`);
        }
        break;
      }
      case 'soup': {
        const wet = (s[1] ?? 100) / 100;
        const depth = (s[2] ?? 23) / 100;
        const stir = 0.2 + ((s[5] ?? 21) / 100) * 1.4;
        const hue = Math.round((currentTime * stir * 140) % 360);
        const gloss = (s[6] ?? 45) / 100;
        filters.push(
          `hue-rotate(${Math.round(hue * wet)}deg) saturate(${Math.round(100 + wet * (70 + gloss * 90))}%) contrast(${Math.round(100 + wet * depth * 35)}%)`
        );
        break;
      }
      default:
        break;
    }
  }

  return {
    filter: filters.length > 0 ? filters.join(' ') : 'none',
    transform: transforms.length > 0 ? transforms.join(' ') : 'none',
  };
}
