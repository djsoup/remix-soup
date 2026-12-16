import { describe, expect, it } from 'vitest';
import {
  applyRippleDelete,
  applyRippleDuplicateNext,
  applyRippleMove,
  applyRippleTrimLeft,
  applyRippleTrimRight,
  applySpeedToVideoClip,
  computeEditedDuration,
  createLoopTrackerState,
  evaluateVideoAtTime,
  findBestWaveformAlignment,
  findTwoAnchorStretchAlignment,
  flattenVideoLayers,
  formatBarsBeats,
  formatTimecode,
  snapTime,
  splitVideoClipAt,
  stepTrackCleanerLoops,
} from './timelineMath';
import type { AudioEditClip, VideoEditClip } from './types';

describe('timelineMath', () => {
  it('formats timecode and bar/beat cleanly', () => {
    expect(formatTimecode(0)).toBe('00:00.000');
    expect(formatTimecode(65.25)).toBe('01:05.250');
    expect(formatBarsBeats(0.5, 0.5, 0)).toBe('1.2');
    expect(formatBarsBeats(2.0, 0.5, 0)).toBe('2.1');
  });

  it('snaps to beatgrid and prioritizes close clip edges', () => {
    // 120 BPM => 0.5s per beat
    const snappedBeat = snapTime(2.12, {
      snapDivision: 1,
      beatDuration: 0.5,
      phase: 0,
    });
    expect(snappedBeat).toBeCloseTo(2.0);

    const snappedEdge = snapTime(2.38, {
      snapDivision: 1,
      beatDuration: 0.5,
      phase: 0,
      snapEdges: [2.35],
      edgeThresholdSec: 0.08,
    });
    expect(snappedEdge).toBeCloseTo(2.35);
  });

  it('computes effective duration with cuts and loops', () => {
    const edits: AudioEditClip[] = [
      { id: '1', kind: 'cut', pos: 10, length: 20 },
      { id: '2', kind: 'loop', pos: 40, length: 5, loop: 3 },
      { id: '3', kind: 'mutevocal', pos: 50, length: 2 },
    ];
    // 100 - 20 + 5*(3-1) = 90
    expect(computeEditedDuration(100, edits)).toBeCloseTo(90);
  });

  it('evaluates stretched video playback time and rate accurately', () => {
    const clips: VideoEditClip[] = [
      {
        id: 'v1',
        layer: 0,
        pos: 10,
        length: 8,
        source: 'D:\\clip.mp4',
        sourcesize: 1000,
        sourcepos: 20,
        sourcelen: 4,
        mode: 'stretch',
      },
    ];
    const evalMid = evaluateVideoAtTime(clips, 14);
    expect(evalMid).not.toBeNull();
    expect(evalMid?.playbackRate).toBeCloseTo(0.5);
    expect(evalMid?.sourceTime).toBeCloseTo(22);
  });

  it('splits a stretched video clip while preserving source continuity', () => {
    const clip: VideoEditClip = {
      id: 'v1',
      layer: 0,
      pos: 10,
      length: 8,
      source: 'D:\\clip.mp4',
      sourcesize: 1000,
      sourcepos: 20,
      sourcelen: 4,
      mode: 'stretch',
    };
    const res = splitVideoClipAt(clip, 14);
    expect(res).not.toBeNull();
    const [left, right] = res!;
    expect(left.pos).toBe(10);
    expect(left.length).toBe(4);
    expect(left.sourcelen).toBeCloseTo(2);
    expect(right.pos).toBe(14);
    expect(right.length).toBe(4);
    expect(right.sourcepos).toBeCloseTo(22);
    expect(right.sourcelen).toBeCloseTo(2);
  });

  it('flattens multi-layer stacked video clips cleanly for VirtualDJ export', () => {
    const clips: VideoEditClip[] = [
      {
        id: 'base',
        layer: 0,
        pos: 0,
        length: 20,
        source: 'D:\\orig.mp4',
        sourcesize: 5000,
        sourcepos: 10,
        sourcelen: 10,
        mode: 'stretch', // 0.5x speed
      },
      {
        id: 'overlay',
        layer: 1,
        pos: 6,
        length: 4,
        source: 'D:\\broll.mp4',
        sourcesize: 3000,
        sourcepos: 2,
        mode: 'normal',
      },
    ];

    const flat = flattenVideoLayers(clips);
    expect(flat).toHaveLength(3);
    // 0..6 of base (rate 0.5 => sourcepos 10, sourcelen 3)
    expect(flat[0]).toMatchObject({ pos: 0, length: 6, source: 'D:\\orig.mp4' });
    expect(flat[0].sourcepos).toBeCloseTo(10);
    expect(flat[0].sourcelen).toBeCloseTo(3);
    // 6..10 of overlay
    expect(flat[1]).toMatchObject({ pos: 6, length: 4, source: 'D:\\broll.mp4', sourcepos: 2 });
    // 10..20 of base (rate 0.5 => sourcepos 15, sourcelen 5)
    expect(flat[2]).toMatchObject({ pos: 10, length: 10, source: 'D:\\orig.mp4' });
    expect(flat[2].sourcepos).toBeCloseTo(15);
    expect(flat[2].sourcelen).toBeCloseTo(5);
  });

  it('auto-aligns shifted waveform envelopes via cross-correlation', () => {
    const peaksPerSec = 100;
    const lenSec = 20;
    const n = peaksPerSec * lenSec;
    const basePeaks = new Float32Array(n);
    const clipPeaks = new Float32Array(n);

    // Create a distinct asymmetric rhythmic pattern on base
    const beats = [1.0, 1.5, 2.25, 3.0, 3.75, 4.5, 5.1, 6.0, 7.2, 8.0, 9.4, 10.0];
    for (const t of beats) {
      const idx = Math.floor(t * peaksPerSec);
      for (let d = 0; d < 6; d++) {
        if (idx + d < n) basePeaks[idx + d] = Math.exp(-d * 0.5);
      }
      // Shift clip pattern by +0.73 seconds
      const cIdx = Math.floor((t + 0.73) * peaksPerSec);
      for (let d = 0; d < 6; d++) {
        if (cIdx + d < n) clipPeaks[cIdx + d] = Math.exp(-d * 0.5);
      }
    }

    const res = findBestWaveformAlignment({
      basePeaks,
      clipPeaks,
      peaksPerSec,
      clipPos: 0.5,
      clipLength: 10,
      clipSourcePos: 0.5, // currently off by 0.73s (true match is 1.23s)
      clipPlaybackRate: 1.0,
      maxShiftSec: 2.0,
    });

    expect(res).not.toBeNull();
    expect(res!.bestSourcePos).toBeCloseTo(1.23, 1);
    expect(res!.confidence).toBeGreaterThan(0.8);
  });

  it('applies speed multiplier with timeline-locked or source-locked anchor', () => {
    const clip: VideoEditClip = {
      id: 'v1',
      layer: 0,
      pos: 0,
      length: 8,
      source: 'D:\\clip.mp4',
      sourcesize: 1000,
      sourcepos: 2,
      sourcelen: 8,
      mode: 'normal',
    };
    const tlLocked = applySpeedToVideoClip(clip, 1.25, 'timeline');
    expect(tlLocked.mode).toBe('stretch');
    expect(tlLocked.sourcelen).toBeCloseTo(10);
    expect(tlLocked.length).toBeUndefined();

    const srcLocked = applySpeedToVideoClip(clip, 1.25, 'source');
    expect(srcLocked.mode).toBe('stretch');
    expect(srcLocked.sourcelen).toBeCloseTo(8);
    expect(srcLocked.length).toBeCloseTo(6.4);
  });

  it('solves both start offset and tempo stretch rate via 2-anchor alignment', () => {
    const peaksPerSec = 100;
    const lenSec = 30;
    const n = peaksPerSec * lenSec;
    const basePeaks = new Float32Array(n);
    const clipPeaks = new Float32Array(n);

    // Build an irregular multi-beat rhythmic pattern over 20s
    // Base plays pattern at 1.0x; clip source plays same pattern 1.08x faster and offset by +0.60s
    const trueOffset = 0.6;
    const trueRate = 1.08;
    const patternTimes: number[] = [];
    let acc = 0.4;
    const steps = [0.47, 0.63, 0.31, 0.79, 0.53, 0.41, 0.67, 0.37];
    let si = 0;
    while (acc < 22) {
      patternTimes.push(acc);
      acc += steps[si % steps.length];
      si++;
    }

    for (const t of patternTimes) {
      const bIdx = Math.floor(t * peaksPerSec);
      const cIdx = Math.floor((trueOffset + t * trueRate) * peaksPerSec);
      for (let d = 0; d < 6; d++) {
        const amp = Math.exp(-d * 0.45);
        if (bIdx + d < n) basePeaks[bIdx + d] = Math.max(basePeaks[bIdx + d], amp);
        if (cIdx + d < n) clipPeaks[cIdx + d] = Math.max(clipPeaks[cIdx + d], amp);
      }
    }

    const res = findTwoAnchorStretchAlignment({
      basePeaks,
      clipPeaks,
      peaksPerSec,
      clipPos: 0,
      clipLength: 18,
      clipSourcePos: 0.2, // off by +0.40s initially
      initialRate: 1.0,   // off by 8% tempo initially!
      maxStartShiftSec: 2.0,
      maxEndDriftSec: 2.5,
    });

    expect(res).not.toBeNull();
    expect(res!.bestSourcePos).toBeCloseTo(trueOffset, 1);
    expect(res!.playbackRate).toBeCloseTo(trueRate, 2);
    expect(res!.bestSourceLen).toBeCloseTo(18 * trueRate, 0);
  });

  it('plays Track Cleaner loop exactly N times and exits cleanly without re-triggering', () => {
    const edits: AudioEditClip[] = [
      { id: 'loop1', kind: 'loop', pos: 2.0, length: 1.0, loop: 3 },
    ];
    const tracker = createLoopTrackerState();

    // Simulate 60fps playback (16ms steps) from 1.9s to 3.5s, including 2-frame async seek lag!
    let t = 1.9;
    let prevT = 1.884;
    let jumps = 0;
    let maxTimeReached = 0;

    for (let frame = 0; frame < 600; frame++) {
      const step = stepTrackCleanerLoops(edits, t, prevT, tracker);
      if (step.jumpToTime !== null) {
        jumps++;
        // Simulate 2 stale frames where HTML5 media still reports old `t` before landing at loop start
        const stale1 = stepTrackCleanerLoops(edits, t + 0.005, t, tracker);
        expect(stale1.jumpToTime).toBeNull();
        expect(stale1.holdingForSeek).toBe(true);
        const stale2 = stepTrackCleanerLoops(edits, t + 0.01, t, tracker);
        expect(stale2.jumpToTime).toBeNull();
        expect(stale2.holdingForSeek).toBe(true);

        prevT = step.jumpToTime;
        t = step.jumpToTime + 0.016;
      } else {
        prevT = t;
        t += 0.016;
      }
      if (t > maxTimeReached) maxTimeReached = t;
      if (t >= 3.5) break;
    }

    // loop="3" means 3 total passes => exactly 2 jumps back to start, then exits cleanly to 3.5s!
    expect(jumps).toBe(2);
    expect(maxTimeReached).toBeGreaterThanOrEqual(3.5);
  });

  it('performs Ripple Trim Right, Ripple Trim Left, Ripple Move, Ripple Delete, and Ripple Duplicate cleanly per layer', () => {
    const baseClips: VideoEditClip[] = [
      { id: 'v1', layer: 0, pos: 0, length: 4, source: 'a.mp4', sourcesize: 10, sourcepos: 2, mode: 'normal' },
      { id: 'v2', layer: 0, pos: 4, length: 6, source: 'b.mp4', sourcesize: 10, sourcepos: 5, mode: 'normal' },
      { id: 'v3', layer: 0, pos: 10, length: 4, source: 'c.mp4', sourcesize: 10, sourcepos: 1, mode: 'normal' },
      { id: 'v2_other', layer: 1, pos: 6, length: 3, source: 'd.mp4', sourcesize: 10, sourcepos: 0, mode: 'normal' },
    ];

    // 1. Ripple Trim Right on v1 (+2s -> len 6): v2 & v3 shift +2s, V2 layer untouched
    const trRight = applyRippleTrimRight(baseClips, 'v1', 6);
    expect(trRight.find((c) => c.id === 'v1')?.length).toBeCloseTo(6);
    expect(trRight.find((c) => c.id === 'v2')?.pos).toBeCloseTo(6);
    expect(trRight.find((c) => c.id === 'v3')?.pos).toBeCloseTo(12);
    expect(trRight.find((c) => c.id === 'v2_other')?.pos).toBeCloseTo(6);

    // 2. Ripple Trim Left on v2 (+1.5s trimmed off head): v2 stays at pos=4, sourcepos=6.5, len=4.5, v3 pulls to 8.5!
    const trLeft = applyRippleTrimLeft(baseClips, 'v2', 1.5);
    expect(trLeft.find((c) => c.id === 'v2')).toMatchObject({ pos: 4, length: 4.5, sourcepos: 6.5 });
    expect(trLeft.find((c) => c.id === 'v3')?.pos).toBeCloseTo(8.5);
    expect(trLeft.find((c) => c.id === 'v2_other')?.pos).toBeCloseTo(6);

    // 3. Ripple Move on v2 (+3s): v2 -> 7, v3 -> 13, v1 stays at 0, V2 untouched
    const moved = applyRippleMove(baseClips, 'v2', 3);
    expect(moved.find((c) => c.id === 'v1')?.pos).toBeCloseTo(0);
    expect(moved.find((c) => c.id === 'v2')?.pos).toBeCloseTo(7);
    expect(moved.find((c) => c.id === 'v3')?.pos).toBeCloseTo(13);
    expect(moved.find((c) => c.id === 'v2_other')?.pos).toBeCloseTo(6);

    // 4. Ripple Delete on v2 (6s): removes v2 and closes gap so v3 moves from 10 -> 4!
    const del = applyRippleDelete(baseClips, 'v2');
    expect(del.shiftedCount).toBe(1);
    expect(del.closedGap).toBeCloseTo(6);
    expect(del.clips.find((c) => c.id === 'v2')).toBeUndefined();
    expect(del.clips.find((c) => c.id === 'v3')?.pos).toBeCloseTo(4);
    expect(del.clips.find((c) => c.id === 'v2_other')?.pos).toBeCloseTo(6);

    // 5. Ripple Duplicate Next on v1: inserts v1_copy at pos=4, pushes v2 -> 8 and v3 -> 14!
    const dup = applyRippleDuplicateNext(baseClips, 'v1', 'v1_copy');
    expect(dup.copy).toMatchObject({ id: 'v1_copy', pos: 4, length: 4 });
    expect(dup.clips.find((c) => c.id === 'v2')?.pos).toBeCloseTo(8);
    expect(dup.clips.find((c) => c.id === 'v3')?.pos).toBeCloseTo(14);
  });
});
