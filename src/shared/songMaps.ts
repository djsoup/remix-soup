import type { AudioEditClip, SongMapKind, SongMapMarker } from './types';

export interface SongMapPresetDef {
  kind: SongMapKind;
  label: string;
  /** Exact VirtualDJ numeric section code stored in `<Scan SongMap="pos:code,..." />` */
  vdjCode: number;
  /** Exact uppercase label stored in legacy VirtualDJ `extra.db` `songmaps` JSON */
  vdjLabel: string;
  /** UI hex color */
  color: string;
  /** Exact VirtualDJ 32-bit ARGB decimal color string (matching VDJ `database.xml`) */
  vdjColor: string;
}

/**
 * VirtualDJ Build 9860+ native SongMap section table (all 13 musical section types;
 * code 13 = Silence/End is filtered on import and emitted on export as track bookends).
 */
export const VDJ_SONG_MAP_SILENCE_CODE = 13;

export const SONG_MAP_PRESETS: SongMapPresetDef[] = [
  { kind: 'intro', label: 'Intro', vdjCode: 0, vdjLabel: 'INTRO', color: '#4a86e6', vdjColor: '4283074278' },
  { kind: 'verse', label: 'Verse', vdjCode: 9, vdjLabel: 'VERSE', color: '#22c55e', vdjColor: '4278255360' },
  { kind: 'prechorus', label: 'Pre-Chorus', vdjCode: 6, vdjLabel: 'PRE-CHORUS', color: '#14b8a6', vdjColor: '4279548070' },
  { kind: 'chorus', label: 'Chorus', vdjCode: 8, vdjLabel: 'CHORUS', color: '#ef4444', vdjColor: '4294901760' },
  { kind: 'postchorus', label: 'Post-Chorus', vdjCode: 7, vdjLabel: 'POST-CHORUS', color: '#f43f5e', vdjColor: '4294197086' },
  { kind: 'buildup', label: 'Buildup', vdjCode: 2, vdjLabel: 'BUILDUP', color: '#f97316', vdjColor: '4294537984' },
  { kind: 'drop', label: 'Drop', vdjCode: 3, vdjLabel: 'DROP', color: '#ec4899', vdjColor: '4293675161' },
  { kind: 'groove', label: 'Groove', vdjCode: 4, vdjLabel: 'GROOVE', color: '#06b6d4', vdjColor: '4278629844' },
  { kind: 'breakdown', label: 'Breakdown', vdjCode: 5, vdjLabel: 'BREAKDOWN', color: '#eab308', vdjColor: '4294967040' },
  { kind: 'break', label: 'Break', vdjCode: 11, vdjLabel: 'BREAK', color: '#f59e0b', vdjColor: '4294286859' },
  { kind: 'bridge', label: 'Bridge', vdjCode: 10, vdjLabel: 'BRIDGE', color: '#a855f7', vdjColor: '4289222135' },
  { kind: 'instrumental', label: 'Instrumental', vdjCode: 12, vdjLabel: 'INSTRUMENTAL', color: '#6366f1', vdjColor: '4284704497' },
  { kind: 'outro', label: 'Outro', vdjCode: 1, vdjLabel: 'OUTRO', color: '#4a86e6', vdjColor: '4283074278' },
  { kind: 'custom', label: 'Section', vdjCode: 12, vdjLabel: 'INSTRUMENTAL', color: '#38bdf8', vdjColor: '4281908728' },
];

export const VDJ_SONG_MAP_CODE_TO_KIND: Record<number, SongMapKind> = {
  0: 'intro',
  1: 'outro',
  2: 'buildup',
  3: 'drop',
  4: 'groove',
  5: 'breakdown',
  6: 'prechorus',
  7: 'postchorus',
  8: 'chorus',
  9: 'verse',
  10: 'bridge',
  11: 'break',
  12: 'instrumental',
};

export function getSongMapPreset(kind: SongMapKind): SongMapPresetDef {
  return SONG_MAP_PRESETS.find((p) => p.kind === kind) ?? SONG_MAP_PRESETS[0];
}

export function vdjCodeToSongMapKind(code: number): SongMapKind | null {
  if (code === VDJ_SONG_MAP_SILENCE_CODE) return null;
  return VDJ_SONG_MAP_CODE_TO_KIND[code] ?? 'custom';
}

export function songMapKindToVdjCode(kind: SongMapKind): number {
  return getSongMapPreset(kind).vdjCode;
}

/**
 * Converts a CSS #RRGGBB hex string to VirtualDJ's unsigned 32-bit ARGB decimal string (0xFFRRGGBB).
 */
export function hexToVdjArgb(hex: string): string {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '4283074278';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const argb = (0xff000000 | (r << 16) | (g << 8) | b) >>> 0;
  return String(argb);
}

/**
 * Converts a VirtualDJ unsigned 32-bit ARGB decimal string (e.g. "4283074278") to #RRGGBB hex.
 */
export function vdjArgbToHex(vdjColor?: string): string | null {
  if (!vdjColor) return null;
  const num = Number(vdjColor);
  if (!Number.isFinite(num) || num <= 0) return null;
  const u32 = num >>> 0;
  const r = (u32 >> 16) & 0xff;
  const g = (u32 >> 8) & 0xff;
  const b = u32 & 0xff;
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Maps a VirtualDJ Song Map label or Remix POI name (e.g. "Chorus 2", "PRE-CHORUS", "Break 1", "Groove")
 * to a `SongMapKind`.
 */
export function inferSongMapKind(name?: string): SongMapKind {
  const lower = (name ?? '').trim().toLowerCase();
  if (!lower) return 'custom';
  if (lower.startsWith('intro')) return 'intro';
  if (lower.startsWith('outro')) return 'outro';
  if (lower.startsWith('pre-chorus') || lower.startsWith('prechorus') || lower.startsWith('pre chorus')) {
    return 'prechorus';
  }
  if (lower.startsWith('post-chorus') || lower.startsWith('postchorus') || lower.startsWith('post chorus')) {
    return 'postchorus';
  }
  if (lower.startsWith('verse')) return 'verse';
  if (lower.startsWith('chorus') || lower.startsWith('hook')) return 'chorus';
  if (lower.startsWith('buildup') || lower.startsWith('build-up') || lower.startsWith('build')) {
    return 'buildup';
  }
  if (lower.startsWith('drop')) return 'drop';
  if (lower.startsWith('groove')) return 'groove';
  if (lower.startsWith('breakdown') || lower.startsWith('break down')) return 'breakdown';
  if (lower.startsWith('break')) return 'break';
  if (lower.startsWith('bridge')) return 'bridge';
  if (lower.startsWith('instrumental') || lower.startsWith('solo')) return 'instrumental';
  if (lower.startsWith('end break')) return 'chorus';
  return 'custom';
}

/**
 * Produces a nice UI display hex color from VirtualDJ's ARGB color (softening pure neon 0xFF00FF00/0xFFFF0000
 * slightly for readability while preserving exact VirtualDJ ARGB value on export).
 */
export function displayColorForSongMap(kind: SongMapKind, vdjColor?: string): string {
  const preset = getSongMapPreset(kind);
  if (!vdjColor) return preset.color;
  if (vdjColor === '4278255360') return '#22c55e';
  if (vdjColor === '4294901760') return '#ef4444';
  if (vdjColor === '4294967040') return '#eab308';
  if (vdjColor === '4283074278') return '#4a86e6';
  return vdjArgbToHex(vdjColor) ?? preset.color;
}

/**
 * Resolves the display hex color for any VirtualDJ POI (Hot Cue, Remix Point, or Action POI)
 * directly from its assigned VirtualDJ ARGB `Color` attribute, falling back cleanly by POI type.
 */
export function resolveVdjCueColor(cue: {
  type?: string;
  name?: string;
  color?: string;
}): string {
  const type = (cue.type || 'cue').toLowerCase();
  if (type === 'remix') {
    return displayColorForSongMap(inferSongMapKind(cue.name), cue.color);
  }
  const parsed = vdjArgbToHex(cue.color);
  if (parsed) return parsed;
  if (type === 'action') return '#c084fc';
  if (type === 'loop') return '#10b981';
  if (type === 'automix') return '#f59e0b';
  if (type === 'beatgrid') return '#64748b';
  if (type === 'load') return '#06b6d4';
  if (type === 'skip') return '#f97316';
  return '#38bdf8';
}

/**
 * Returns crisp dark or white foreground text for a given #RRGGBB badge fill color.
 */
export function getContrastTextColor(hex: string): '#0b101a' | '#ffffff' {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58 ? '#0b101a' : '#ffffff';
}

/**
 * Auto-numbers repeated Song Map labels cleanly (e.g. Verse, Verse 2, Chorus, Chorus 2).
 */
export function nextSongMapNameForKind(
  kind: SongMapKind,
  existing: SongMapMarker[]
): string {
  const preset = getSongMapPreset(kind);
  if (kind === 'intro' || kind === 'outro') return preset.label;
  const count = existing.filter((p) => p.kind === kind).length;
  return count === 0 ? preset.label : `${preset.label} ${count + 1}`;
}

function buildNumberedSongMapMarkers(
  entries: Array<{ pos: number; kind: SongMapKind }>,
  createId?: () => string
): SongMapMarker[] {
  const sorted = [...entries].sort((a, b) => a.pos - b.pos);
  const counts = new Map<SongMapKind, number>();
  const markers: SongMapMarker[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const { pos, kind } = sorted[i];
    const preset = getSongMapPreset(kind);
    let name: string;
    if (kind === 'intro' || kind === 'outro') {
      name = preset.label;
    } else {
      const nextCount = (counts.get(kind) ?? 0) + 1;
      counts.set(kind, nextCount);
      name = nextCount === 1 ? preset.label : `${preset.label} ${nextCount}`;
    }
    markers.push({
      id: createId ? createId() : `sm_${i + 1}`,
      kind,
      name,
      pos: Math.max(0, pos),
      color: preset.color,
      vdjColor: preset.vdjColor,
    });
  }
  return markers;
}

/**
 * Parses VirtualDJ's native `<Scan ... SongMap="0:13,1.1101:0,30.381:9,..." />` attribute
 * into `SongMapMarker[]`. Strips Silence/End (`code === 13`) markers and optionally unmaps
 * edited `.vdjedit` timestamps back to source-audio timestamps.
 */
export function parseVdjScanSongMap(
  rawAttr: string,
  options?: {
    mapPos?: (pos: number) => number;
    createId?: () => string;
  }
): SongMapMarker[] {
  if (!rawAttr || !rawAttr.trim()) return [];
  const entries: Array<{ pos: number; kind: SongMapKind }> = [];

  for (const rawToken of rawAttr.split(',')) {
    const token = rawToken.trim();
    if (!token) continue;
    const colonIdx = token.indexOf(':');
    if (colonIdx <= 0) continue;
    const posNum = Number(token.slice(0, colonIdx).trim());
    const codeNum = Number(token.slice(colonIdx + 1).trim());
    if (!Number.isFinite(posNum) || !Number.isFinite(codeNum)) continue;
    const kind = vdjCodeToSongMapKind(Math.round(codeNum));
    if (!kind) continue; // skip code 13 (Silence / End)
    const clampedPos = Math.max(0, posNum);
    const mappedPos = options?.mapPos ? options.mapPos(clampedPos) : clampedPos;
    entries.push({ pos: mappedPos, kind });
  }

  return buildNumberedSongMapMarkers(entries, options?.createId);
}

/**
 * Parses legacy VirtualDJ `extra.db` `songmaps` JSON (`[[-70,"INTRO"],[22155,"DROP"],...]`)
 * into `SongMapMarker[]`, clamping any slight negative leading millisecond offset to `0`.
 */
export function parseVdjExtraDbSongMap(
  rawJson: string,
  createId?: () => string
): SongMapMarker[] {
  if (!rawJson || !rawJson.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const entries: Array<{ pos: number; kind: SongMapKind }> = [];
  for (const item of parsed) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const ms = Number(item[0]);
    const rawLabel = typeof item[1] === 'string' ? item[1].trim() : '';
    if (!Number.isFinite(ms) || !rawLabel) continue;
    if (rawLabel.toUpperCase() === 'SILENCE' || rawLabel.toUpperCase() === 'END') continue;
    entries.push({
      pos: Math.max(0, ms / 1000),
      kind: inferSongMapKind(rawLabel),
    });
  }

  return buildNumberedSongMapMarkers(entries, createId);
}

function formatSongMapSeconds(sec: number): string {
  const safe = Math.max(0, sec);
  if (Math.abs(safe) < 1e-6) return '0';
  return Number(safe.toFixed(5)).toString();
}

/**
 * Serializes `SongMapMarker[]` into VirtualDJ's native `<Scan SongMap="pos:code,..." />` attribute.
 * Emits leading `0:13` if the first section starts after `0.05s` and trailing `<duration>:13` when
 * `durationSec` extends past the last section.
 */
export function serializeVdjScanSongMap(
  markers: SongMapMarker[],
  durationSec?: number
): string {
  if (!markers || markers.length === 0) return '';
  const sorted = [...markers]
    .filter((m) => Number.isFinite(m.pos))
    .sort((a, b) => a.pos - b.pos);
  if (sorted.length === 0) return '';

  const pairs: string[] = [];
  const firstPos = Math.max(0, sorted[0].pos);
  if (firstPos > 0.05) {
    pairs.push(`0:${VDJ_SONG_MAP_SILENCE_CODE}`);
  }

  let lastWrittenPos = -Infinity;
  for (const m of sorted) {
    const pos = Math.max(0, m.pos);
    if (Math.abs(pos - lastWrittenPos) <= 0.02) continue;
    lastWrittenPos = pos;
    const code = songMapKindToVdjCode(m.kind);
    pairs.push(`${formatSongMapSeconds(pos)}:${code}`);
  }

  if (durationSec && Number.isFinite(durationSec) && durationSec > lastWrittenPos + 0.05) {
    pairs.push(`${formatSongMapSeconds(durationSec)}:${VDJ_SONG_MAP_SILENCE_CODE}`);
  }

  return pairs.join(',');
}

export interface DetectSongMapsParams {
  peaks: Float32Array;
  peaksPerSec: number;
  duration: number;
  beatDuration: number;
  phase: number;
  /** Optional Track Cleaner audio edits so cut sections are skipped cleanly */
  audioEdits?: AudioEditClip[];
  /** Optional acapella vocal stem peaks (100 Hz) if already loaded for higher verse/chorus accuracy */
  vocalPeaks?: Float32Array;
  vocalPeaksPerSec?: number;
  /** Optional ID factory */
  createId?: () => string;
}

function mergeCutRanges(audioEdits?: AudioEditClip[]): Array<{ start: number; end: number }> {
  if (!audioEdits || audioEdits.length === 0) return [];
  const cuts = audioEdits
    .filter((e) => e.kind === 'cut' && e.length > 0.01)
    .map((e) => ({ start: e.pos, end: e.pos + e.length }))
    .sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const c of cuts) {
    const prev = merged[merged.length - 1];
    if (prev && c.start <= prev.end + 0.02) {
      prev.end = Math.max(prev.end, c.end);
    } else {
      merged.push({ ...c });
    }
  }
  return merged;
}

/**
 * Offline structural waveform analyzer (fallback for tracks without a VirtualDJ Song Map).
 * Segments the track onto exact 4-bar / 8-bar DJ phrase boundaries using waveform energy,
 * bar-to-bar novelty, and optional vocal stem presence, labeling sections as
 * Intro, Verse, Buildup, Chorus, Breakdown, and Outro.
 */
export function detectSongMapsFromWaveform(
  params: DetectSongMapsParams
): SongMapMarker[] {
  const {
    peaks,
    peaksPerSec,
    duration,
    beatDuration,
    phase,
    vocalPeaks,
    vocalPeaksPerSec,
  } = params;

  if (!peaks || peaks.length === 0 || duration < 16) return [];

  const safeBeat = beatDuration > 0.2 && beatDuration < 1.5 ? beatDuration : 0.5;
  const barSec = safeBeat * 4;
  let gridStart = phase % barSec;
  if (gridStart < 0) gridStart += barSec;
  if (gridStart > barSec * 0.5) gridStart = Math.max(0, gridStart - barSec);

  const totalRawBars = Math.max(4, Math.floor((duration - gridStart) / barSec));
  const cutRanges = mergeCutRanges(params.audioEdits);

  const audibleBars: Array<{
    sourcePos: number;
    energy: number;
    vocal: number;
    isCutResume: boolean;
  }> = [];
  let maxEnergy = 1e-6;
  let maxVocal = 1e-6;
  let prevWasCut = false;

  for (let b = 0; b < totalRawBars; b++) {
    const t0 = gridStart + b * barSec;
    const t1 = Math.min(duration, t0 + barSec);
    const tMid = (t0 + t1) * 0.5;
    const insideCut = cutRanges.some((c) => tMid > c.start + 0.05 && tMid < c.end - 0.05);
    if (insideCut) {
      prevWasCut = true;
      continue;
    }

    let barPos = t0;
    const overlappingCut = cutRanges.find((c) => barPos > c.start + 0.005 && barPos < c.end - 0.005);
    if (overlappingCut) {
      barPos = overlappingCut.end;
    }

    const i0 = Math.max(0, Math.floor(barPos * peaksPerSec));
    const i1 = Math.min(peaks.length, Math.ceil(t1 * peaksPerSec));
    let sumSq = 0;
    let count = 0;
    for (let i = i0; i < i1; i++) {
      const v = peaks[i];
      sumSq += v * v;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    if (rms > maxEnergy) maxEnergy = rms;

    let vRms = 0;
    if (vocalPeaks && vocalPeaks.length > 0 && vocalPeaksPerSec && vocalPeaksPerSec > 0) {
      const v0 = Math.max(0, Math.floor(barPos * vocalPeaksPerSec));
      const v1 = Math.min(vocalPeaks.length, Math.ceil(t1 * vocalPeaksPerSec));
      let vSum = 0;
      let vCnt = 0;
      for (let i = v0; i < v1; i++) {
        vSum += vocalPeaks[i] * vocalPeaks[i];
        vCnt++;
      }
      vRms = vCnt > 0 ? Math.sqrt(vSum / vCnt) : 0;
      if (vRms > maxVocal) maxVocal = vRms;
    }

    audibleBars.push({
      sourcePos: barPos,
      energy: rms,
      vocal: vRms,
      isCutResume: prevWasCut && audibleBars.length > 0,
    });
    prevWasCut = false;
  }

  const totalBars = audibleBars.length;
  if (totalBars < 4) {
    const intro = getSongMapPreset('intro');
    return [
      {
        id: params.createId ? params.createId() : 'sm_1',
        kind: 'intro',
        name: 'Intro',
        pos: audibleBars[0]?.sourcePos ?? gridStart,
        color: intro.color,
        vdjColor: intro.vdjColor,
      },
    ];
  }

  const barEnergy = new Float32Array(totalBars);
  const barVocal = new Float32Array(totalBars);
  for (let b = 0; b < totalBars; b++) {
    barEnergy[b] = audibleBars[b].energy / maxEnergy;
    barVocal[b] = vocalPeaks ? audibleBars[b].vocal / maxVocal : 0;
  }

  const phraseBars = totalBars >= 48 ? 8 : 4;
  const stepBars = 4;
  const blockNovelty: Array<{ bar: number; score: number }> = [];

  for (let b = stepBars; b <= totalBars - stepBars; b += stepBars) {
    const win = Math.min(phraseBars, b, totalBars - b);
    let leftE = 0;
    let rightE = 0;
    let leftV = 0;
    let rightV = 0;
    for (let k = 0; k < win; k++) {
      leftE += barEnergy[b - 1 - k];
      rightE += barEnergy[b + k];
      leftV += barVocal[b - 1 - k];
      rightV += barVocal[b + k];
    }
    leftE /= win;
    rightE /= win;
    leftV /= win;
    rightV /= win;

    const energyDelta = Math.abs(rightE - leftE);
    const vocalDelta = vocalPeaks ? Math.abs(rightV - leftV) * 0.45 : 0;
    const bar8Bonus = b % 8 === 0 ? 1.18 : 0.92;
    blockNovelty.push({
      bar: b,
      score: (energyDelta + vocalDelta) * bar8Bonus,
    });
  }

  const minGapBars = totalBars >= 40 ? 8 : 4;
  const targetSections = Math.max(4, Math.min(9, Math.round(totalBars / (totalBars >= 64 ? 14 : 10))));
  const boundaries: number[] = [0];

  for (let b = 1; b < totalBars; b++) {
    if (audibleBars[b].isCutResume) {
      const tooClose = boundaries.some((prev) => Math.abs(prev - b) < 2);
      if (!tooClose && totalBars - b >= 2) {
        boundaries.push(b);
      }
    }
  }

  const ranked = [...blockNovelty].sort((a, b) => b.score - a.score);
  for (const cand of ranked) {
    if (boundaries.length >= targetSections) break;
    if (cand.score < 0.055 && boundaries.length >= 4) break;
    const tooClose = boundaries.some((b) => Math.abs(b - cand.bar) < minGapBars);
    const tooCloseToEnd = totalBars - cand.bar < Math.max(4, minGapBars - 2);
    if (!tooClose && !tooCloseToEnd) {
      boundaries.push(cand.bar);
    }
  }

  boundaries.sort((a, b) => a - b);

  const refinedBounds: number[] = [boundaries[0]];
  for (let i = 1; i < boundaries.length; i++) {
    const prev = refinedBounds[refinedBounds.length - 1];
    const cur = boundaries[i];
    if (cur - prev >= 28) {
      const mid = prev + Math.round((cur - prev) / 16) * 8;
      if (mid > prev + 4 && cur - mid >= 8) refinedBounds.push(mid);
    }
    refinedBounds.push(cur);
  }
  const lastB = refinedBounds[refinedBounds.length - 1];
  if (totalBars - lastB >= 16) {
    const outroBar = Math.max(lastB + 8, Math.floor((totalBars - 8) / 4) * 4);
    if (outroBar < totalBars - 3) refinedBounds.push(outroBar);
  }

  const sections: Array<{
    startBar: number;
    endBar: number;
    energy: number;
    vocal: number;
    kind?: SongMapKind;
  }> = refinedBounds.map((startBar, i) => {
    const endBar = i + 1 < refinedBounds.length ? refinedBounds[i + 1] : totalBars;
    let sumE = 0;
    let sumV = 0;
    for (let b = startBar; b < endBar; b++) {
      sumE += barEnergy[b];
      sumV += barVocal[b];
    }
    const len = Math.max(1, endBar - startBar);
    return {
      startBar,
      endBar,
      energy: sumE / len,
      vocal: sumV / len,
    };
  });

  const sortedEnergies = sections.map((s) => s.energy).sort((a, b) => a - b);
  const medianE = sortedEnergies[Math.floor(sortedEnergies.length * 0.5)] ?? 0.5;
  const highE = sortedEnergies[Math.floor(sortedEnergies.length * 0.72)] ?? 0.7;
  const lowE = sortedEnergies[Math.floor(sortedEnergies.length * 0.28)] ?? 0.35;

  const markers: SongMapMarker[] = [];
  let verseNum = 0;
  let chorusNum = 0;
  let breakNum = 0;
  let buildNum = 0;

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const nextSec = sections[i + 1];
    const prevSec = sections[i - 1];
    let kind: SongMapKind;

    if (i === 0) {
      kind = 'intro';
    } else if (i === sections.length - 1 && sec.energy <= highE * 0.98) {
      kind = 'outro';
    } else if (sec.energy >= highE || (sec.energy >= medianE * 1.08 && (!prevSec || sec.energy > prevSec.energy + 0.06))) {
      kind = 'chorus';
    } else if (
      i >= 2 &&
      i <= sections.length - 2 &&
      (sec.energy <= lowE || (prevSec && sec.energy < prevSec.energy - 0.14))
    ) {
      if (nextSec && nextSec.energy >= highE && sec.endBar - sec.startBar <= 8 && sec.energy > lowE * 0.85) {
        kind = 'buildup';
      } else {
        kind = 'breakdown';
      }
    } else if (
      nextSec &&
      nextSec.energy >= highE &&
      sec.endBar - sec.startBar <= 8 &&
      prevSec &&
      prevSec.kind === 'verse'
    ) {
      kind = 'buildup';
    } else {
      kind = 'verse';
    }

    (sec as { kind?: SongMapKind }).kind = kind;

    let name: string;
    if (kind === 'intro') {
      name = 'Intro';
    } else if (kind === 'outro') {
      name = 'Outro';
    } else if (kind === 'verse') {
      verseNum++;
      name = verseNum === 1 ? 'Verse' : `Verse ${verseNum}`;
    } else if (kind === 'chorus') {
      chorusNum++;
      name = chorusNum === 1 ? 'Chorus' : `Chorus ${chorusNum}`;
    } else if (kind === 'breakdown') {
      breakNum++;
      name = breakNum === 1 ? 'Breakdown' : `Breakdown ${breakNum}`;
    } else if (kind === 'buildup') {
      buildNum++;
      name = buildNum === 1 ? 'Buildup' : `Buildup ${buildNum}`;
    } else {
      name = getSongMapPreset(kind).label;
    }

    const preset = getSongMapPreset(kind);
    const pos = Math.max(0, audibleBars[sec.startBar]?.sourcePos ?? gridStart + sec.startBar * barSec);
    markers.push({
      id: params.createId ? params.createId() : `sm_${i + 1}`,
      kind,
      name,
      pos,
      color: preset.color,
      vdjColor: preset.vdjColor,
    });
  }

  return markers;
}
