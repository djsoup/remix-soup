import type { AudioEditClip, SongPhaseKind, SongPhaseMarker } from './types';

export interface SongPhasePresetDef {
  kind: SongPhaseKind;
  label: string;
  /** UI hex color */
  color: string;
  /** Exact VirtualDJ 32-bit ARGB decimal color string (matching VDJ database.xml) */
  vdjColor: string;
}

export const SONG_PHASE_PRESETS: SongPhasePresetDef[] = [
  { kind: 'intro', label: 'Intro', color: '#4a86e6', vdjColor: '4283074278' },
  { kind: 'verse', label: 'Verse', color: '#22c55e', vdjColor: '4278255360' },
  { kind: 'build', label: 'Build', color: '#f97316', vdjColor: '4294537984' },
  { kind: 'chorus', label: 'Chorus', color: '#ef4444', vdjColor: '4294901760' },
  { kind: 'drop', label: 'Drop', color: '#ec4899', vdjColor: '4293675161' },
  { kind: 'breakdown', label: 'Breakdown', color: '#eab308', vdjColor: '4294967040' },
  { kind: 'bridge', label: 'Bridge', color: '#a855f7', vdjColor: '4289222135' },
  { kind: 'outro', label: 'Outro', color: '#4a86e6', vdjColor: '4283074278' },
  { kind: 'custom', label: 'Section', color: '#38bdf8', vdjColor: '4281908728' },
];

export function getSongPhasePreset(kind: SongPhaseKind): SongPhasePresetDef {
  return SONG_PHASE_PRESETS.find((p) => p.kind === kind) ?? SONG_PHASE_PRESETS[0];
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
 * Maps a VirtualDJ Remix POI name (e.g., "Chorus 2", "Break 1", "Intro") to a SongPhaseKind.
 */
export function inferSongPhaseKind(name?: string): SongPhaseKind {
  const lower = (name ?? '').trim().toLowerCase();
  if (!lower) return 'custom';
  if (lower.startsWith('intro')) return 'intro';
  if (lower.startsWith('outro')) return 'outro';
  if (lower.startsWith('verse')) return 'verse';
  if (lower.startsWith('chorus') || lower.startsWith('hook')) return 'chorus';
  if (lower.startsWith('drop')) return 'drop';
  if (lower.startsWith('build') || lower.startsWith('pre-chorus') || lower.startsWith('prechorus')) {
    return 'build';
  }
  if (lower.startsWith('break')) return 'breakdown';
  if (lower.startsWith('bridge')) return 'bridge';
  if (lower.startsWith('end break')) return 'chorus';
  return 'custom';
}

/**
 * Produces a nice UI display hex color from VirtualDJ's ARGB color (softening pure neon 0xFF00FF00/0xFFFF0000
 * slightly for readability while preserving exact VirtualDJ ARGB value on export).
 */
export function displayColorForPhase(kind: SongPhaseKind, vdjColor?: string): string {
  const preset = getSongPhasePreset(kind);
  if (!vdjColor) return preset.color;
  // If the stored ARGB matches one of VirtualDJ's canonical primary colors, return our crisp studio swatch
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
    return displayColorForPhase(inferSongPhaseKind(cue.name), cue.color);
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
 * Auto-numbers repeated phase labels cleanly (e.g. Verse, Verse 2, Chorus, Chorus 2).
 */
export function nextPhaseNameForKind(
  kind: SongPhaseKind,
  existing: SongPhaseMarker[]
): string {
  const preset = getSongPhasePreset(kind);
  if (kind === 'intro' || kind === 'outro') return preset.label;
  const count = existing.filter((p) => p.kind === kind).length;
  return count === 0 ? preset.label : `${preset.label} ${count + 1}`;
}

export interface DetectSongPhasesParams {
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
 * Algoriddim djay-inspired structural phrase analyzer.
 * Segments the track onto exact 4-bar / 8-bar DJ phrase boundaries using waveform energy,
 * dynamic punch, bar-to-bar novelty, and optional vocal stem presence, labeling sections as
 * Intro, Verse, Build, Chorus, Breakdown, and Outro.
 */
export function detectSongPhasesFromWaveform(
  params: DetectSongPhasesParams
): SongPhaseMarker[] {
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
  // Snap phrase grid anchor cleanly to the first non-negative beatgrid bar
  let gridStart = phase % barSec;
  if (gridStart < 0) gridStart += barSec;
  if (gridStart > barSec * 0.5) gridStart = Math.max(0, gridStart - barSec);

  const totalRawBars = Math.max(4, Math.floor((duration - gridStart) / barSec));
  const cutRanges = mergeCutRanges(params.audioEdits);

  // Build ordered list of AUDIBLE bars (skipping any bars inside Track Cleaner <cut> regions)
  // so 100% of detected Song Phases land on audible music and survive .vdjedit export!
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

    // If the bar's start sits slightly inside a cut that ended right before tMid, clamp to cut exit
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
    const intro = getSongPhasePreset('intro');
    return [
      {
        id: params.createId ? params.createId() : 'phase_1',
        kind: 'intro',
        name: 'Intro',
        pos: audibleBars[0]?.sourcePos ?? gridStart,
        color: intro.color,
        vdjColor: intro.vdjColor,
      },
    ];
  }

  // Normalize energies 0..1 across audible bars
  const barEnergy = new Float32Array(totalBars);
  const barVocal = new Float32Array(totalBars);
  for (let b = 0; b < totalBars; b++) {
    barEnergy[b] = audibleBars[b].energy / maxEnergy;
    barVocal[b] = vocalPeaks ? audibleBars[b].vocal / maxVocal : 0;
  }

  // Group into 4-bar blocks (16 beats — standard DJ phrase grid!)
  const phraseBars = totalBars >= 48 ? 8 : 4;
  const stepBars = 4; // evaluate candidate boundaries every 4 bars (16 beats)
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

    // Novelty = energy jump + vocal presence shift + subtle preference for 8-bar multiples
    const energyDelta = Math.abs(rightE - leftE);
    const vocalDelta = vocalPeaks ? Math.abs(rightV - leftV) * 0.45 : 0;
    const bar8Bonus = b % 8 === 0 ? 1.18 : 0.92;
    blockNovelty.push({
      bar: b,
      score: (energyDelta + vocalDelta) * bar8Bonus,
    });
  }

  // Pick strong structural boundaries with minimum spacing of 8 bars (or 4 bars on short/cut tracks)
  const minGapBars = totalBars >= 40 ? 8 : 4;
  const targetSections = Math.max(4, Math.min(9, Math.round(totalBars / (totalBars >= 64 ? 14 : 10))));
  const boundaries: number[] = [0];

  // Always seed structural boundaries right where audio resumes after a Track Cleaner <cut>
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

  // Fill any overly long untouched stretch (> 24 bars) cleanly at an 8-bar midpoint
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
  // Ensure there is an Outro boundary near the end if the last section is very long
  const lastB = refinedBounds[refinedBounds.length - 1];
  if (totalBars - lastB >= 16) {
    const outroBar = Math.max(lastB + 8, Math.floor((totalBars - 8) / 4) * 4);
    if (outroBar < totalBars - 3) refinedBounds.push(outroBar);
  }

  // Compute average energy per detected section
  const sections: Array<{
    startBar: number;
    endBar: number;
    energy: number;
    vocal: number;
    kind?: SongPhaseKind;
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

  // Compute quantiles of section energy for robust classification across loud/quiet masters
  const sortedEnergies = sections.map((s) => s.energy).sort((a, b) => a - b);
  const medianE = sortedEnergies[Math.floor(sortedEnergies.length * 0.5)] ?? 0.5;
  const highE = sortedEnergies[Math.floor(sortedEnergies.length * 0.72)] ?? 0.7;
  const lowE = sortedEnergies[Math.floor(sortedEnergies.length * 0.28)] ?? 0.35;

  const markers: SongPhaseMarker[] = [];
  let verseNum = 0;
  let chorusNum = 0;
  let breakNum = 0;
  let buildNum = 0;

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const nextSec = sections[i + 1];
    const prevSec = sections[i - 1];
    let kind: SongPhaseKind;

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
      // If energy rises sharply into the very next Chorus and this section is short (<= 8 bars), call it a Build
      if (nextSec && nextSec.energy >= highE && sec.endBar - sec.startBar <= 8 && sec.energy > lowE * 0.85) {
        kind = 'build';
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
      kind = 'build';
    } else {
      kind = 'verse';
    }

    // Store assigned kind back on section object for next iteration reference
    (sec as { kind?: SongPhaseKind }).kind = kind;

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
    } else if (kind === 'build') {
      buildNum++;
      name = buildNum === 1 ? 'Build' : `Build ${buildNum}`;
    } else {
      name = getSongPhasePreset(kind).label;
    }

    const preset = getSongPhasePreset(kind);
    const pos = Math.max(0, audibleBars[sec.startBar]?.sourcePos ?? gridStart + sec.startBar * barSec);
    markers.push({
      id: params.createId ? params.createId() : `phase_${i + 1}`,
      kind,
      name,
      pos,
      color: preset.color,
      vdjColor: preset.vdjColor,
    });
  }

  return markers;
}
