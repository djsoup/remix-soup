import type { AudioEditClip, SnapDivision, VideoEditClip } from './types';
import { createClipId } from './vdjedit';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Formats seconds into MM:SS.mmm timecode.
 */
export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/**
 * Formats seconds into Bar.Beat (4/4) relative to beatgrid phase.
 */
export function formatBarsBeats(
  seconds: number,
  beatDuration?: number,
  phase = 0
): string {
  if (!beatDuration || beatDuration <= 0) return '—';
  const totalBeats = (seconds - phase) / beatDuration;
  const bar = Math.floor(totalBeats / 4) + 1;
  const beat = ((Math.floor(totalBeats) % 4) + 4) % 4 + 1;
  return `${bar}.${beat}`;
}

/**
 * Snaps a timeline timestamp to the nearest beatgrid subdivision (or edge points).
 */
export function snapTime(
  time: number,
  options: {
    snapDivision: SnapDivision;
    beatDuration?: number;
    phase?: number;
    snapEdges?: number[];
    edgeThresholdSec?: number;
    maxDuration?: number;
  }
): number {
  const {
    snapDivision,
    beatDuration,
    phase = 0,
    snapEdges = [],
    edgeThresholdSec = 0.12,
    maxDuration = Infinity,
  } = options;

  let candidate = clamp(time, 0, maxDuration);

  // Magnetic clip edge snapping takes priority when close
  let bestEdge: number | null = null;
  let bestEdgeDist = edgeThresholdSec;
  for (const edge of snapEdges) {
    const d = Math.abs(candidate - edge);
    if (d <= bestEdgeDist) {
      bestEdgeDist = d;
      bestEdge = edge;
    }
  }
  if (bestEdge !== null) {
    return clamp(bestEdge, 0, maxDuration);
  }

  // Beatgrid snapping
  if (snapDivision > 0 && beatDuration && beatDuration > 0) {
    const step = beatDuration * snapDivision;
    const snapped = Math.round((candidate - phase) / step) * step + phase;
    candidate = clamp(snapped, 0, maxDuration);
  }

  return candidate;
}

/**
 * Computes the effective output track duration after applying Track Cleaner
 * <cut> removals and <loop> extensions.
 */
export function computeEditedDuration(
  sourceDuration: number,
  audioEdits: AudioEditClip[]
): number {
  if (sourceDuration <= 0) return 0;
  let delta = 0;
  for (const edit of audioEdits) {
    if (edit.kind === 'cut') {
      delta -= Math.min(edit.length, Math.max(0, sourceDuration - edit.pos));
    } else if (edit.kind === 'loop') {
      const repeats = Math.max(1, Math.round(edit.loop ?? 2));
      // loop="3" plays the segment 3 times total (+2 extra lengths)
      delta += edit.length * (repeats - 1);
    }
  }
  return Math.max(0, sourceDuration + delta);
}

/**
 * Returns the active top-most visible video clip and exact source timestamp + playbackRate
 * for a given timeline position `time`.
 */
export function evaluateVideoAtTime(
  videoClips: VideoEditClip[],
  time: number,
  hiddenLayers?: Set<number>
): {
  clip: VideoEditClip;
  sourceTime: number;
  playbackRate: number;
} | null {
  let active: VideoEditClip | null = null;
  for (const clip of videoClips) {
    if (hiddenLayers?.has(clip.layer ?? 0)) continue;
    if (time >= clip.pos && time < clip.pos + clip.length) {
      const clipLayer = clip.layer ?? 0;
      const activeLayer = active?.layer ?? -1;
      if (!active || clipLayer > activeLayer || (clipLayer === activeLayer && clip.pos >= active.pos)) {
        active = clip;
      }
    }
  }
  if (!active) return null;

  return evaluateClipPlaybackAtTime(active, time);
}

/**
 * Evaluates a single clip's sourceTime and playbackRate at timeline position `time`.
 */
export function evaluateClipPlaybackAtTime(
  clip: VideoEditClip,
  time: number
): {
  clip: VideoEditClip;
  sourceTime: number;
  playbackRate: number;
} {
  const offset = time - clip.pos;
  if (clip.mode === 'stretch' && clip.sourcelen && clip.length > 0) {
    const rate = clip.sourcelen / clip.length;
    return {
      clip,
      sourceTime: Math.max(0, clip.sourcepos + offset * rate),
      playbackRate: clamp(rate, 0.1, 8.0),
    };
  }
  return {
    clip,
    sourceTime: Math.max(0, clip.sourcepos + offset),
    playbackRate: 1.0,
  };
}

/**
 * Evaluates all active video clips across all layers at timeline position `time`,
 * returning at most one clip per layer (highest pos wins on same-layer overlap).
 */
export function evaluateAllLayersAtTime(
  videoClips: VideoEditClip[],
  time: number
): Map<number, { clip: VideoEditClip; sourceTime: number; playbackRate: number }> {
  const byLayer = new Map<number, VideoEditClip>();
  for (const clip of videoClips) {
    if (time >= clip.pos && time < clip.pos + clip.length) {
      const layer = clip.layer ?? 0;
      const prev = byLayer.get(layer);
      if (!prev || clip.pos >= prev.pos) {
        byLayer.set(layer, clip);
      }
    }
  }
  const result = new Map<
    number,
    { clip: VideoEditClip; sourceTime: number; playbackRate: number }
  >();
  for (const [layer, clip] of byLayer.entries()) {
    result.set(layer, evaluateClipPlaybackAtTime(clip, time));
  }
  return result;
}

/**
 * Slices a VideoEditClip to a sub-interval [sliceStart, sliceEnd] on the timeline,
 * accurately preserving sourcepos, sourcelen, and stretch playback rate.
 */
export function sliceVideoClipInterval(
  clip: VideoEditClip,
  sliceStart: number,
  sliceEnd: number
): VideoEditClip {
  const offset = sliceStart - clip.pos;
  const newLen = sliceEnd - sliceStart;
  if (clip.mode === 'stretch' && clip.sourcelen !== undefined && clip.length > 0) {
    const rate = clip.sourcelen / clip.length;
    return {
      ...clip,
      pos: sliceStart,
      length: newLen,
      sourcepos: Math.max(0, clip.sourcepos + offset * rate),
      sourcelen: Math.max(0.001, newLen * rate),
    };
  }
  return {
    ...clip,
    pos: sliceStart,
    length: newLen,
    sourcepos: Math.max(0, clip.sourcepos + offset),
    sourcelen: undefined,
  };
}

/**
 * Flattens multi-layer stacked VideoEditClips into a pure, non-overlapping list of
 * VirtualDJ-compatible <video> segments where higher layers override lower layers.
 */
export function flattenVideoLayers(
  videoClips: VideoEditClip[],
  hiddenLayers?: Set<number>
): VideoEditClip[] {
  const visible = videoClips.filter((c) => !hiddenLayers?.has(c.layer ?? 0) && c.length > 0.0005);
  if (visible.length === 0) return [];

  const pointsSet = new Set<number>();
  for (const c of visible) {
    pointsSet.add(Math.round(c.pos * 1_000_000) / 1_000_000);
    pointsSet.add(Math.round((c.pos + c.length) * 1_000_000) / 1_000_000);
  }
  const points = Array.from(pointsSet).sort((a, b) => a - b);

  interface TaggedSlice {
    originId: string;
    slice: VideoEditClip;
  }

  const tagged: TaggedSlice[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const t0 = points[i];
    const t1 = points[i + 1];
    if (t1 - t0 <= 0.0005) continue;
    const mid = (t0 + t1) / 2;

    let winner: VideoEditClip | null = null;
    for (const c of visible) {
      if (mid >= c.pos && mid < c.pos + c.length) {
        const cLayer = c.layer ?? 0;
        const wLayer = winner?.layer ?? -1;
        if (!winner || cLayer > wLayer || (cLayer === wLayer && c.pos >= winner.pos)) {
          winner = c;
        }
      }
    }
    if (!winner) continue;

    const prev = tagged[tagged.length - 1];
    if (
      prev &&
      prev.originId === winner.id &&
      Math.abs(prev.slice.pos + prev.slice.length - t0) < 0.0005
    ) {
      // Extend contiguous segment from the same original clip
      const mergedLen = t1 - prev.slice.pos;
      prev.slice = sliceVideoClipInterval(winner, prev.slice.pos, t1);
      prev.slice.length = mergedLen;
    } else {
      tagged.push({
        originId: winner.id,
        slice: sliceVideoClipInterval(winner, t0, t1),
      });
    }
  }

  return tagged.map((t) => ({ ...t.slice, layer: 0 }));
}

/**
 * Computes the optimal sourcepos shift (in seconds) that best aligns a video clip's
 * 100Hz peak audio envelope against the base remix audio's 100Hz peak envelope
 * using normalized cross-correlation over [-maxShiftSec, +maxShiftSec].
 */
export function findBestWaveformAlignment(params: {
  basePeaks: Float32Array;
  clipPeaks: Float32Array;
  peaksPerSec: number;
  clipPos: number;
  clipLength: number;
  clipSourcePos: number;
  clipPlaybackRate: number;
  maxShiftSec?: number;
}): {
  bestSourcePos: number;
  shiftSec: number;
  confidence: number;
} | null {
  const {
    basePeaks,
    clipPeaks,
    peaksPerSec,
    clipPos,
    clipLength,
    clipSourcePos,
    clipPlaybackRate,
    maxShiftSec = 4.0,
  } = params;

  if (basePeaks.length < 20 || clipPeaks.length < 20 || peaksPerSec <= 0) {
    return null;
  }

  // Analyze up to 16 seconds of the clip for fast, accurate onset matching
  const windowSec = Math.min(clipLength, 16);
  const sampleCount = Math.floor(windowSec * peaksPerSec);
  if (sampleCount < 25) return null;

  // Build onset-emphasized (first-difference rectified) base envelope over [clipPos, clipPos + windowSec]
  const baseStartIdx = Math.floor(clipPos * peaksPerSec);
  if (baseStartIdx < 0 || baseStartIdx + sampleCount >= basePeaks.length) {
    return null;
  }

  const baseVec = new Float32Array(sampleCount);
  let baseMean = 0;
  for (let i = 0; i < sampleCount; i++) {
    const idx = baseStartIdx + i;
    const cur = basePeaks[idx];
    const prev = idx > 0 ? basePeaks[idx - 1] : cur;
    const val = cur * 0.55 + Math.max(0, cur - prev) * 1.45;
    baseVec[i] = val;
    baseMean += val;
  }
  baseMean /= sampleCount;

  let baseEnergy = 0;
  for (let i = 0; i < sampleCount; i++) {
    baseVec[i] -= baseMean;
    baseEnergy += baseVec[i] * baseVec[i];
  }
  if (baseEnergy < 1e-6) return null;
  const baseNorm = Math.sqrt(baseEnergy);

  const maxShiftBins = Math.floor(maxShiftSec * peaksPerSec);
  const clipStartBin = clipSourcePos * peaksPerSec;

  let bestShiftBins = 0;
  let bestScore = -Infinity;

  // Coarse pass (step 2 bins = 20ms), then fine pass (step 1 bin = 10ms)
  const evaluateShift = (shiftBins: number): number => {
    const startBin = clipStartBin + shiftBins;
    if (startBin < 0) return -Infinity;
    const endBin = startBin + sampleCount * clipPlaybackRate;
    if (endBin >= clipPeaks.length - 1) return -Infinity;

    let sum = 0;
    const vals = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      const fIdx = startBin + i * clipPlaybackRate;
      const idx = Math.floor(fIdx);
      const cur = clipPeaks[idx];
      const prev = idx > 0 ? clipPeaks[idx - 1] : cur;
      const v = cur * 0.55 + Math.max(0, cur - prev) * 1.45;
      vals[i] = v;
      sum += v;
    }
    const mean = sum / sampleCount;
    let dot = 0;
    let energy = 0;
    for (let i = 0; i < sampleCount; i++) {
      const centered = vals[i] - mean;
      dot += baseVec[i] * centered;
      energy += centered * centered;
    }
    if (energy < 1e-6) return -Infinity;
    return dot / (baseNorm * Math.sqrt(energy));
  };

  // Exact 1-bin (10ms) cross-correlation scan so sharp drum transients are never skipped
  for (let s = -maxShiftBins; s <= maxShiftBins; s++) {
    const score = evaluateShift(s);
    if (score > bestScore) {
      bestScore = score;
      bestShiftBins = s;
    }
  }

  if (!Number.isFinite(bestScore)) return null;

  const shiftSec = bestShiftBins / peaksPerSec;
  return {
    bestSourcePos: Math.max(0, clipSourcePos + shiftSec),
    shiftSec,
    confidence: clamp(bestScore, 0, 1),
  };
}

/**
 * Finds all active audio edits covering a given source timestamp.
 */
export function evaluateAudioEditsAtTime(
  audioEdits: AudioEditClip[],
  time: number
): AudioEditClip[] {
  return audioEdits.filter((e) => time >= e.pos && time < e.pos + e.length);
}

export interface LoopTrackerState {
  /** Current 1-based pass number for each active loop edit */
  passCounts: Map<string, number>;
  /** Loop edit IDs that have finished all N passes and exited cleanly */
  completed: Set<string>;
  /** Loop edit IDs currently waiting for async HTML5 media seek to land near loop.pos */
  awaitingSeekLanding: Set<string>;
}

export function createLoopTrackerState(): LoopTrackerState {
  return {
    passCounts: new Map(),
    completed: new Set(),
    awaitingSeekLanding: new Set(),
  };
}

export function resetLoopTracker(state: LoopTrackerState): void {
  state.passCounts.clear();
  state.completed.clear();
  state.awaitingSeekLanding.clear();
}

export interface LoopStepResult {
  /** If non-null, playback should jump to this timestamp (loop start) */
  jumpToTime: number | null;
  /** If true, media is still landing from a previous loop jump; hold previous time */
  holdingForSeek: boolean;
  /** Live HUD loop progress when inside an uncompleted loop */
  progress: { editId: string; iteration: number; total: number } | null;
}

/**
 * Deterministic state machine for Track Cleaner <loop pos length loop="N" /> playback.
 * Guarantees that a loop with loop="N" plays exactly N passes (N-1 jumps back to pos)
 * and exits cleanly past pos + length without re-triggering or double-counting.
 */
export function stepTrackCleanerLoops(
  audioEdits: AudioEditClip[],
  currentTime: number,
  prevTime: number,
  tracker: LoopTrackerState
): LoopStepResult {
  const loops = audioEdits.filter((e) => e.kind === 'loop' && e.length > 0.02);

  for (const loopEdit of loops) {
    const start = loopEdit.pos;
    const end = loopEdit.pos + loopEdit.length;
    const total = Math.max(1, Math.round(loopEdit.loop ?? 2));
    const triggerEdge = Math.max(start + loopEdit.length * 0.5, end - 0.025);

    // If we just jumped back to `start`, wait until media.currentTime actually lands in the first half of the loop
    if (tracker.awaitingSeekLanding.has(loopEdit.id)) {
      const landed = currentTime >= start - 0.1 && currentTime < start + loopEdit.length * 0.5;
      if (landed) {
        tracker.awaitingSeekLanding.delete(loopEdit.id);
      } else {
        const iter = tracker.passCounts.get(loopEdit.id) ?? 1;
        return {
          jumpToTime: null,
          holdingForSeek: true,
          progress: { editId: loopEdit.id, iteration: iter, total },
        };
      }
    }

    if (tracker.completed.has(loopEdit.id)) {
      // Allow re-arming only if playback has genuinely moved before the loop start
      if (currentTime < start - 0.05) {
        tracker.completed.delete(loopEdit.id);
      }
      continue;
    }

    // Track entering the loop region (Pass 1)
    const insideLoop = currentTime >= start && currentTime < end;
    if (insideLoop && !tracker.passCounts.has(loopEdit.id)) {
      tracker.passCounts.set(loopEdit.id, 1);
    }

    const currentPass = tracker.passCounts.get(loopEdit.id);
    const crossedEnd =
      (currentPass !== undefined && currentTime >= triggerEdge) ||
      (prevTime >= start && prevTime < end && currentTime >= triggerEdge);

    if (crossedEnd) {
      const pass = currentPass ?? 1;
      if (pass < total) {
        const nextPass = pass + 1;
        tracker.passCounts.set(loopEdit.id, nextPass);
        tracker.awaitingSeekLanding.add(loopEdit.id);
        return {
          jumpToTime: start,
          holdingForSeek: false,
          progress: { editId: loopEdit.id, iteration: nextPass, total },
        };
      } else {
        // Finished all N passes — mark completed so subsequent frames exit cleanly past `end`!
        tracker.completed.add(loopEdit.id);
        tracker.passCounts.delete(loopEdit.id);
        return {
          jumpToTime: null,
          holdingForSeek: false,
          progress: null,
        };
      }
    }

    if (insideLoop && currentPass !== undefined) {
      return {
        jumpToTime: null,
        holdingForSeek: false,
        progress: { editId: loopEdit.id, iteration: currentPass, total },
      };
    }
  }

  return {
    jumpToTime: null,
    holdingForSeek: false,
    progress: null,
  };
}

/**
 * Splits a video clip at a given timeline timestamp into two contiguous clips,
 * preserving stretch speed and source continuity.
 */
export function splitVideoClipAt(
  clip: VideoEditClip,
  splitPos: number
): [VideoEditClip, VideoEditClip] | null {
  const minLen = 0.05;
  if (splitPos <= clip.pos + minLen || splitPos >= clip.pos + clip.length - minLen) {
    return null;
  }

  const leftLen = splitPos - clip.pos;
  const rightLen = clip.length - leftLen;

  if (clip.mode === 'stretch' && clip.sourcelen !== undefined) {
    const rate = clip.sourcelen / clip.length;
    const leftSourceLen = leftLen * rate;
    const rightSourceLen = rightLen * rate;
    return [
      {
        ...clip,
        length: leftLen,
        sourcelen: leftSourceLen,
      },
      {
        ...clip,
        id: createClipId('vid'),
        pos: splitPos,
        length: rightLen,
        sourcepos: clip.sourcepos + leftSourceLen,
        sourcelen: rightSourceLen,
      },
    ];
  }

  return [
    {
      ...clip,
      length: leftLen,
    },
    {
      ...clip,
      id: createClipId('vid'),
      pos: splitPos,
      length: rightLen,
      sourcepos: clip.sourcepos + leftLen,
    },
  ];
}

/**
 * Splits an audio edit clip at a timeline timestamp.
 */
export function splitAudioEditAt(
  clip: AudioEditClip,
  splitPos: number
): [AudioEditClip, AudioEditClip] | null {
  const minLen = 0.05;
  if (splitPos <= clip.pos + minLen || splitPos >= clip.pos + clip.length - minLen) {
    return null;
  }
  const leftLen = splitPos - clip.pos;
  const rightLen = clip.length - leftLen;
  return [
    { ...clip, length: leftLen },
    { ...clip, id: createClipId('aud'), pos: splitPos, length: rightLen },
  ];
}

export function getClipPlaybackRate(clip: VideoEditClip): number {
  if (clip.mode !== 'stretch' || !clip.sourcelen || clip.length <= 0) {
    return 1;
  }
  return clip.sourcelen / clip.length;
}

/**
 * Applies a target playback speed multiplier to a VideoEditClip.
 * - anchor === 'timeline': keeps timeline `length` fixed, adjusts `sourcelen = length * rate`
 * - anchor === 'source': keeps source footage `sourcelen` fixed, adjusts timeline `length = sourcelen / rate`
 */
export function applySpeedToVideoClip(
  clip: VideoEditClip,
  targetRate: number,
  anchor: 'timeline' | 'source' = 'timeline'
): Partial<VideoEditClip> {
  const rate = clamp(targetRate, 0.1, 8.0);
  const currentSourceLen = clip.sourcelen ?? clip.length;

  if (Math.abs(rate - 1.0) < 0.0005) {
    if (anchor === 'source') {
      return {
        mode: 'normal',
        length: Math.max(0.05, currentSourceLen),
        sourcelen: undefined,
      };
    }
    return {
      mode: 'normal',
      sourcelen: undefined,
    };
  }

  if (anchor === 'source') {
    return {
      mode: 'stretch',
      sourcelen: currentSourceLen,
      length: Math.max(0.05, currentSourceLen / rate),
    };
  }

  return {
    mode: 'stretch',
    sourcelen: Math.max(0.05, clip.length * rate),
  };
}

/**
 * 2-Anchor Auto-Stretch Sync:
 * Uses a 2-pass multi-rate start lock (tolerant of up to ±18% tempo mismatch)
 * followed by end-window drift measurement & iterative refinement to solve BOTH
 * `sourcepos` AND `sourcelen` (`mode="stretch"`), locking tempo across the entire clip!
 */
export function findTwoAnchorStretchAlignment(params: {
  basePeaks: Float32Array;
  clipPeaks: Float32Array;
  peaksPerSec: number;
  clipPos: number;
  clipLength: number;
  clipSourcePos: number;
  initialRate: number;
  maxStartShiftSec?: number;
  maxEndDriftSec?: number;
}): {
  bestSourcePos: number;
  bestSourceLen: number;
  playbackRate: number;
  startShiftSec: number;
  endDriftSec: number;
  confidence: number;
} | null {
  const {
    basePeaks,
    clipPeaks,
    peaksPerSec,
    clipPos,
    clipLength,
    clipSourcePos,
    initialRate,
    maxStartShiftSec = 4.0,
    maxEndDriftSec = 3.5,
  } = params;

  if (clipLength < 4.0) {
    const single = findBestWaveformAlignment({
      basePeaks,
      clipPeaks,
      peaksPerSec,
      clipPos,
      clipLength,
      clipSourcePos,
      clipPlaybackRate: initialRate,
      maxShiftSec: maxStartShiftSec,
    });
    if (!single) return null;
    return {
      bestSourcePos: single.bestSourcePos,
      bestSourceLen: clipLength * initialRate,
      playbackRate: initialRate,
      startShiftSec: single.shiftSec,
      endDriftSec: 0,
      confidence: single.confidence,
    };
  }

  const anchorWindow = clamp(clipLength * 0.25, 2.5, 5.5);

  // Pass 1: Search a small grid of candidate tempo ratios around initialRate (±16% in 4% steps)
  // so Anchor 1 locks cleanly even when the remix BPM differs significantly from the original video!
  const rateMultipliers = [0.84, 0.88, 0.92, 0.96, 1.0, 1.04, 1.08, 1.12, 1.16];
  let bestStart: {
    bestSourcePos: number;
    shiftSec: number;
    confidence: number;
    rate: number;
  } | null = null;

  for (const mult of rateMultipliers) {
    const candRate = clamp(initialRate * mult, 0.25, 4.0);
    const match = findBestWaveformAlignment({
      basePeaks,
      clipPeaks,
      peaksPerSec,
      clipPos,
      clipLength: anchorWindow,
      clipSourcePos,
      clipPlaybackRate: candRate,
      maxShiftSec: maxStartShiftSec,
    });
    if (match && (!bestStart || match.confidence > bestStart.confidence)) {
      bestStart = { ...match, rate: candRate };
    }
  }

  if (!bestStart) return null;

  // Pass 2: Lock Anchor 2 at the end of the clip using the winning coarse rate,
  // solve exact tempo rate, then refine both anchors at that exact rate!
  const endWindowTimelineOffset = clipLength - anchorWindow;
  let currentStartSrc = bestStart.bestSourcePos;
  let currentRate = bestStart.rate;
  let finalConfidence = bestStart.confidence;
  let lastEndShift = 0;

  for (let iter = 0; iter < 2; iter++) {
    const expectedEndSrc = currentStartSrc + endWindowTimelineOffset * currentRate;
    const endMatch = findBestWaveformAlignment({
      basePeaks,
      clipPeaks,
      peaksPerSec,
      clipPos: clipPos + endWindowTimelineOffset,
      clipLength: anchorWindow,
      clipSourcePos: expectedEndSrc,
      clipPlaybackRate: currentRate,
      maxShiftSec: iter === 0 ? maxEndDriftSec : 0.4,
    });
    if (!endMatch) break;

    lastEndShift = endMatch.shiftSec;
    const actualSourceSpan = endMatch.bestSourcePos - currentStartSrc;
    if (actualSourceSpan <= 0.2) break;

    currentRate = clamp(actualSourceSpan / endWindowTimelineOffset, 0.25, 4.0);

    // Re-refine Anchor 1 at the solved exact rate so start offset is razor-sharp
    const refinedStart = findBestWaveformAlignment({
      basePeaks,
      clipPeaks,
      peaksPerSec,
      clipPos,
      clipLength: anchorWindow,
      clipSourcePos: currentStartSrc,
      clipPlaybackRate: currentRate,
      maxShiftSec: 0.4,
    });
    if (refinedStart) {
      currentStartSrc = refinedStart.bestSourcePos;
      finalConfidence = Math.min(refinedStart.confidence, endMatch.confidence);
    } else {
      finalConfidence = Math.min(bestStart.confidence, endMatch.confidence);
    }
  }

  return {
    bestSourcePos: currentStartSrc,
    bestSourceLen: clipLength * currentRate,
    playbackRate: currentRate,
    startShiftSec: currentStartSrc - clipSourcePos,
    endDriftSec: lastEndShift,
    confidence: finalConfidence,
  };
}

/**
 * Ripple Trim Right: resizes a video clip's right edge (preserving playback speed) and shifts
 * every downstream video clip on the same layer by the exact length delta.
 */
export function applyRippleTrimRight(
  origClips: VideoEditClip[],
  clipId: string,
  newLength: number
): VideoEditClip[] {
  const target = origClips.find((c) => c.id === clipId);
  if (!target) return origClips;

  const clampedLen = Math.max(0.1, newLength);
  const deltaLen = clampedLen - target.length;
  const origEnd = target.pos + target.length;
  const targetLayer = target.layer ?? 0;

  return origClips.map((c) => {
    if (c.id === clipId) {
      if (c.mode === 'stretch' && c.sourcelen && c.length > 0) {
        const rate = c.sourcelen / c.length;
        return {
          ...c,
          length: clampedLen,
          sourcelen: Math.max(0.05, clampedLen * rate),
        };
      }
      return { ...c, length: clampedLen };
    }
    if ((c.layer ?? 0) === targetLayer && c.pos >= origEnd - 0.005) {
      return { ...c, pos: Math.max(0, c.pos + deltaLen) };
    }
    return c;
  });
}

/**
 * Ripple Trim Left: trims `trimDelta` seconds from a video clip's in-point while keeping its
 * timeline `pos` anchored and pulling/pushing all downstream clips on the same layer by `-trimDelta`.
 */
export function applyRippleTrimLeft(
  origClips: VideoEditClip[],
  clipId: string,
  trimDelta: number
): VideoEditClip[] {
  const target = origClips.find((c) => c.id === clipId);
  if (!target) return origClips;

  const rate =
    target.mode === 'stretch' && target.sourcelen && target.length > 0
      ? target.sourcelen / target.length
      : 1;
  const minDelta = -target.sourcepos / rate;
  const maxDelta = target.length - 0.1;
  const clampedDelta = clamp(trimDelta, minDelta, maxDelta);
  const newLen = Math.max(0.1, target.length - clampedDelta);
  const newSourcePos = Math.max(0, target.sourcepos + clampedDelta * rate);
  const origEnd = target.pos + target.length;
  const targetLayer = target.layer ?? 0;

  return origClips.map((c) => {
    if (c.id === clipId) {
      if (c.mode === 'stretch' && c.sourcelen) {
        return {
          ...c,
          length: newLen,
          sourcepos: newSourcePos,
          sourcelen: Math.max(0.05, c.sourcelen - clampedDelta * rate),
        };
      }
      return {
        ...c,
        length: newLen,
        sourcepos: newSourcePos,
      };
    }
    if ((c.layer ?? 0) === targetLayer && c.pos >= origEnd - 0.005) {
      return { ...c, pos: Math.max(0, c.pos - clampedDelta) };
    }
    return c;
  });
}

/**
 * Ripple Move (Track Slide Forward): moves a video clip and every downstream clip on the
 * same layer together by `deltaPos` seconds.
 */
export function applyRippleMove(
  origClips: VideoEditClip[],
  clipId: string,
  deltaPos: number
): VideoEditClip[] {
  const target = origClips.find((c) => c.id === clipId);
  if (!target) return origClips;

  const effectiveDelta = Math.max(-target.pos, deltaPos);
  const targetLayer = target.layer ?? 0;

  return origClips.map((c) => {
    if (c.id === clipId || ((c.layer ?? 0) === targetLayer && c.pos >= target.pos - 0.005)) {
      return { ...c, pos: Math.max(0, c.pos + effectiveDelta) };
    }
    return c;
  });
}

/**
 * Ripple Delete: removes a video clip and closes the gap by shifting all downstream clips
 * on the same layer earlier by the removed clip's length.
 */
export function applyRippleDelete(
  origClips: VideoEditClip[],
  clipId: string
): { clips: VideoEditClip[]; shiftedCount: number; closedGap: number } {
  const target = origClips.find((c) => c.id === clipId);
  if (!target) return { clips: origClips, shiftedCount: 0, closedGap: 0 };

  const origEnd = target.pos + target.length;
  const targetLayer = target.layer ?? 0;
  let shiftedCount = 0;

  const clips = origClips
    .filter((c) => c.id !== clipId)
    .map((c) => {
      if ((c.layer ?? 0) === targetLayer && c.pos >= origEnd - 0.005) {
        shiftedCount++;
        return { ...c, pos: Math.max(0, c.pos - target.length) };
      }
      return c;
    });

  return { clips, shiftedCount, closedGap: target.length };
}

/**
 * Ripple Duplicate Next: inserts a duplicate right after `clipId` and pushes downstream clips
 * on the same layer right by `target.length` so nothing gets overwritten.
 */
export function applyRippleDuplicateNext(
  origClips: VideoEditClip[],
  clipId: string,
  newId: string
): { clips: VideoEditClip[]; copy: VideoEditClip | null } {
  const target = origClips.find((c) => c.id === clipId);
  if (!target) return { clips: origClips, copy: null };

  const origEnd = target.pos + target.length;
  const targetLayer = target.layer ?? 0;
  const copy: VideoEditClip = {
    ...target,
    id: newId,
    pos: origEnd,
  };

  const shifted = origClips.map((c) => {
    if (c.id !== clipId && (c.layer ?? 0) === targetLayer && c.pos >= origEnd - 0.005) {
      return { ...c, pos: c.pos + target.length };
    }
    return c;
  });

  return {
    clips: [...shifted, copy].sort((a, b) => a.pos - b.pos),
    copy,
  };
}
