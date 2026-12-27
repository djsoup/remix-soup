import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AudioEditClip,
  StemBundleEntry,
  StemMode,
  VideoCacheSummary,
  VideoEditClip,
  VideoLayerState,
} from '../../shared/types';
import {
  clamp,
  createLoopTrackerState,
  evaluateAllLayersAtTime,
  evaluateAudioEditsAtTime,
  evaluateVideoAtTime,
  getClipPlaybackRate,
  resetLoopTracker,
  stepTrackCleanerLoops,
} from '../../shared/timelineMath';

export type DeckSlot = 'A' | 'B';

export interface LayerDeckRenderState {
  activeSlot: DeckSlot;
  urlA: string | null;
  urlB: string | null;
  activeHasClip: boolean;
}

export interface PlaybackEngineOptions {
  baseSourcePath: string;
  baseIsVideo: boolean;
  duration: number;
  audioEdits: AudioEditClip[];
  videoClips: VideoEditClip[];
  videoLayers: VideoLayerState[];
  cacheSummary: VideoCacheSummary | null;
  useCachedProxies: boolean;
  stemsMap: Record<string, StemBundleEntry>;
  baseStemMode: StemMode;
  previewEdited: boolean;
  masterVolume: number;
  masterMuted: boolean;
  audioMixBalance: number;
  baseAudioMuted: boolean;
  baseAudioSolo: boolean;
  baseAudioRef: React.RefObject<HTMLMediaElement | null>;
  baseAcapellaRef: React.RefObject<HTMLAudioElement | null>;
  baseInstrumentalRef: React.RefObject<HTMLAudioElement | null>;
  /** Per-video-layer stem <audio> elements keyed by layer.index */
  layerStemAudioRefs: React.RefObject<Map<number, HTMLAudioElement>>;
  /** Map keyed by `${layerIndex}:A` and `${layerIndex}:B` */
  layerDeckRefs: React.RefObject<Map<string, HTMLVideoElement>>;
}

export interface PlaybackEngineState {
  currentTime: number;
  isPlaying: boolean;
  activeVideoClip: VideoEditClip | null;
  layerDecks: Record<number, LayerDeckRenderState>;
  activeLayerClips: Record<number, VideoEditClip | null>;
  layerStemUrls: Record<number, string | null>;
  activeAudioEdits: AudioEditClip[];
  loopProgress: { editId: string; iteration: number; total: number } | null;
  seek: (time: number) => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
}

interface InternalDeckMeta {
  activeSlot: DeckSlot;
  clipIdA: string | null;
  clipIdB: string | null;
  urlA: string | null;
  urlB: string | null;
  activeHasClip: boolean;
  cuedTargetA: { clipId: string; sourcepos: number } | null;
  cuedTargetB: { clipId: string; sourcepos: number } | null;
}

export function deckKey(layerIdx: number, slot: DeckSlot): string {
  return `${layerIdx}:${slot}`;
}

export function usePlaybackEngine(opts: PlaybackEngineOptions): PlaybackEngineState {
  const {
    baseSourcePath,
    duration,
    audioEdits,
    videoClips,
    videoLayers,
    cacheSummary,
    useCachedProxies,
    stemsMap,
    baseStemMode,
    previewEdited,
    masterVolume,
    masterMuted,
    audioMixBalance,
    baseAudioMuted,
    baseAudioSolo,
    baseAudioRef,
    baseAcapellaRef,
    baseInstrumentalRef,
    layerStemAudioRefs,
    layerDeckRefs,
  } = opts;

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [layerDecks, setLayerDecks] = useState<Record<number, LayerDeckRenderState>>({});
  const [layerStemUrls, setLayerStemUrls] = useState<Record<number, string | null>>({});
  const [loopProgress, setLoopProgress] = useState<{
    editId: string;
    iteration: number;
    total: number;
  } | null>(null);

  const isPlayingRef = useRef(false);
  const currentTimeRef = useRef(0);
  const lastFrameTsRef = useRef<number | null>(null);
  const loopTrackerRef = useRef(createLoopTrackerState());
  const internalDecksRef = useRef<Map<number, InternalDeckMeta>>(new Map());
  const layerStemUrlsRef = useRef<Record<number, string | null>>({});
  const pendingLayerStemSeeksRef = useRef<Map<number, { time: number; rate: number }>>(
    new Map()
  );
  const pendingSeeksRef = useRef<Map<string, { time: number; rate: number; autoPlay: boolean }>>(
    new Map()
  );

  const baseStemReady = Boolean(
    baseSourcePath &&
      stemsMap[baseSourcePath]?.status === 'ready' &&
      stemsMap[baseSourcePath]?.acapellaPath &&
      stemsMap[baseSourcePath]?.instrumentalPath
  );

  const resolvePlaybackUrl = useCallback(
    (sourcePath: string): string | null => {
      if (!sourcePath || !window.vdjApi) return null;
      if (useCachedProxies && cacheSummary) {
        const entry = cacheSummary.entries[sourcePath];
        if (entry && entry.status === 'ready' && entry.proxyPath) {
          return window.vdjApi.toMediaUrl(entry.proxyPath);
        }
      }
      return window.vdjApi.toMediaUrl(sourcePath);
    },
    [useCachedProxies, cacheSummary]
  );

  const hiddenLayers = useMemo(() => {
    const s = new Set<number>();
    for (const l of videoLayers) {
      if (!l.visible) s.add(l.index);
    }
    return s;
  }, [videoLayers]);

  const anySolo = useMemo(
    () => baseAudioSolo || videoLayers.some((l) => l.audioSolo),
    [baseAudioSolo, videoLayers]
  );

  const getBaseGain = useCallback(
    (time: number): {
      muted: boolean;
      volume: number;
      effectiveStem: StemMode;
    } => {
      if (masterMuted || baseAudioMuted) {
        return { muted: true, volume: 0, effectiveStem: 'full' };
      }
      if (anySolo && !baseAudioSolo) {
        return { muted: true, volume: 0, effectiveStem: 'full' };
      }
      const balanceGain = audioMixBalance <= 0.5 ? 1 : (1 - audioMixBalance) * 2;
      const activeEdits = evaluateAudioEditsAtTime(audioEdits, time);
      const hasMuteVocal = previewEdited && activeEdits.some((e) => e.kind === 'mutevocal');
      const hasReverse = previewEdited && activeEdits.some((e) => e.kind === 'reverse');

      // Determine active stem channel (real VDJ instrumental stem for <mutevocal> when stems are ready!)
      let effectiveStem: StemMode = baseStemReady ? baseStemMode : 'full';
      let fxDuck = hasReverse ? 0.45 : 1.0;

      if (hasMuteVocal) {
        if (baseStemReady) {
          if (effectiveStem === 'acapella') {
            // Muting vocal while in Acapella mode silences vocals cleanly!
            fxDuck = 0;
          } else {
            // Switch seamlessly to real VirtualDJ Instrumental stem during <mutevocal>!
            effectiveStem = 'instrumental';
          }
        } else {
          fxDuck = 0.18;
        }
      }

      const vol = clamp(masterVolume * balanceGain * fxDuck, 0, 1);
      return { muted: vol <= 0.001, volume: vol, effectiveStem };
    },
    [
      masterMuted,
      baseAudioMuted,
      anySolo,
      baseAudioSolo,
      audioMixBalance,
      audioEdits,
      previewEdited,
      masterVolume,
      baseStemReady,
      baseStemMode,
    ]
  );

  // Sync base stem <audio> elements (Acapella & Instrumental) with base timeline
  const syncBaseStemElements = useCallback(
    (timelineTime: number, playing: boolean, forceSeek = false) => {
      const g = getBaseGain(timelineTime);
      const baseEl = baseAudioRef.current;
      const acaEl = baseAcapellaRef.current;
      const instEl = baseInstrumentalRef.current;

      if (baseEl) {
        const useBaseAudio = !g.muted && g.effectiveStem === 'full';
        baseEl.muted = !useBaseAudio;
        if (useBaseAudio) baseEl.volume = g.volume;
      }

      const syncSecondary = (el: HTMLAudioElement | null, active: boolean) => {
        if (!el) return;
        el.muted = !active || g.muted;
        if (active && !g.muted) el.volume = g.volume;
        if (!baseStemReady) {
          if (!el.paused) el.pause();
          return;
        }
        if (el.readyState >= 1) {
          const drift = Math.abs(el.currentTime - timelineTime);
          if (forceSeek || drift > (playing ? 0.12 : 0.03)) {
            try {
              el.currentTime = Math.max(0, timelineTime);
            } catch {
              // ignore
            }
          }
          if (playing && el.paused) {
            el.play().catch(() => {});
          } else if (!playing && !el.paused) {
            el.pause();
          }
        }
      };

      syncSecondary(acaEl, g.effectiveStem === 'acapella');
      syncSecondary(instEl, g.effectiveStem === 'instrumental');
    },
    [getBaseGain, baseAudioRef, baseAcapellaRef, baseInstrumentalRef, baseStemReady]
  );

  const getLayerAudioGain = useCallback(
    (layerIdx: number): { muted: boolean; volume: number } => {
      const layer = videoLayers.find((l) => l.index === layerIdx);
      if (!layer || masterMuted || layer.audioMuted) return { muted: true, volume: 0 };
      if (anySolo && !layer.audioSolo) return { muted: true, volume: 0 };
      const balanceGain = audioMixBalance >= 0.5 ? 1 : audioMixBalance * 2;
      const vol = clamp(masterVolume * layer.audioVolume * balanceGain, 0, 1);
      return { muted: vol <= 0.001, volume: vol };
    },
    [videoLayers, masterMuted, anySolo, audioMixBalance, masterVolume]
  );

  // Pre-sort clips per layer for O(log n) / instant lookahead lookup
  const clipsByLayer = useMemo(() => {
    const map = new Map<number, VideoEditClip[]>();
    for (const c of videoClips) {
      const l = c.layer ?? 0;
      const arr = map.get(l) ?? [];
      arr.push(c);
      map.set(l, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => a.pos - b.pos);
    }
    return map;
  }, [videoClips]);

  const findNextUpcomingClip = useCallback(
    (layerIdx: number, afterTime: number, excludeClipId: string | null): VideoEditClip | null => {
      const arr = clipsByLayer.get(layerIdx);
      if (!arr) return null;
      for (const c of arr) {
        if (c.id === excludeClipId) continue;
        if (c.pos >= afterTime - 0.02 && c.pos <= afterTime + 10.0) {
          return c;
        }
      }
      return null;
    },
    [clipsByLayer]
  );

  const syncAllLayerVideos = useCallback(
    (timelineTime: number, playing: boolean, forceSeek = false) => {
      const activeByLayer = evaluateAllLayersAtTime(videoClips, timelineTime);
      const deckMap = layerDeckRefs.current;
      let uiChanged = false;

      for (const layer of videoLayers) {
        let meta = internalDecksRef.current.get(layer.index);
        if (!meta) {
          meta = {
            activeSlot: 'A',
            clipIdA: null,
            clipIdB: null,
            urlA: null,
            urlB: null,
            activeHasClip: false,
            cuedTargetA: null,
            cuedTargetB: null,
          };
          internalDecksRef.current.set(layer.index, meta);
          uiChanged = true;
        }

        const evalRes = activeByLayer.get(layer.index) ?? null;

        if (!evalRes) {
          if (meta.activeHasClip) {
            meta.activeHasClip = false;
            uiChanged = true;
          }
          // Pause active deck when no clip covers playhead
          const activeVid = deckMap?.get(deckKey(layer.index, meta.activeSlot));
          if (activeVid) {
            if (!activeVid.paused) activeVid.pause();
            activeVid.muted = true;
          }
          // Still lookahead-cue the next upcoming clip on the standby deck!
          const upcoming = findNextUpcomingClip(layer.index, timelineTime, null);
          if (upcoming) {
            const standby: DeckSlot = meta.activeSlot === 'A' ? 'B' : 'A';
            const standbyUrl = resolvePlaybackUrl(upcoming.source);
            const standbyCued = standby === 'A' ? meta.cuedTargetA : meta.cuedTargetB;
            const currentUrl = standby === 'A' ? meta.urlA : meta.urlB;

            if (standbyUrl !== currentUrl) {
              if (standby === 'A') {
                meta.urlA = standbyUrl;
                meta.clipIdA = upcoming.id;
                meta.cuedTargetA = { clipId: upcoming.id, sourcepos: upcoming.sourcepos };
              } else {
                meta.urlB = standbyUrl;
                meta.clipIdB = upcoming.id;
                meta.cuedTargetB = { clipId: upcoming.id, sourcepos: upcoming.sourcepos };
              }
              pendingSeeksRef.current.set(deckKey(layer.index, standby), {
                time: upcoming.sourcepos,
                rate: getClipPlaybackRate(upcoming),
                autoPlay: false,
              });
              uiChanged = true;
            } else if (
              !standbyCued ||
              standbyCued.clipId !== upcoming.id ||
              Math.abs(standbyCued.sourcepos - upcoming.sourcepos) > 0.02
            ) {
              const standbyVid = deckMap?.get(deckKey(layer.index, standby));
              if (standby === 'A') {
                meta.clipIdA = upcoming.id;
                meta.cuedTargetA = { clipId: upcoming.id, sourcepos: upcoming.sourcepos };
              } else {
                meta.clipIdB = upcoming.id;
                meta.cuedTargetB = { clipId: upcoming.id, sourcepos: upcoming.sourcepos };
              }
              if (standbyVid && standbyVid.readyState >= 1) {
                if (!standbyVid.paused) standbyVid.pause();
                standbyVid.muted = true;
                standbyVid.playbackRate = getClipPlaybackRate(upcoming);
                try {
                  standbyVid.currentTime = Math.max(0, upcoming.sourcepos);
                } catch {
                  // ignore
                }
              }
            }
          }
          continue;
        }

        // Active clip exists! Check if standby deck ALREADY pre-cued this exact clip!
        const desiredUrl = resolvePlaybackUrl(evalRes.clip.source);
        const standbySlot: DeckSlot = meta.activeSlot === 'A' ? 'B' : 'A';
        const standbyClipId = standbySlot === 'A' ? meta.clipIdA : meta.clipIdB;
        const standbyUrl = standbySlot === 'A' ? meta.urlA : meta.urlB;

        let justSwapped = false;
        if (standbyClipId === evalRes.clip.id && standbyUrl === desiredUrl) {
          // ZERO-SEEK INSTANT SWAP to pre-buffered standby deck!
          const oldActiveVid = deckMap?.get(deckKey(layer.index, meta.activeSlot));
          if (oldActiveVid) {
            if (!oldActiveVid.paused) oldActiveVid.pause();
            oldActiveVid.muted = true;
          }
          meta.activeSlot = standbySlot;
          justSwapped = true;
          uiChanged = true;
        }

        if (!meta.activeHasClip) {
          meta.activeHasClip = true;
          uiChanged = true;
        }

        const activeSlot = meta.activeSlot;
        const activeKey = deckKey(layer.index, activeSlot);
        const currentActiveUrl = activeSlot === 'A' ? meta.urlA : meta.urlB;
        const activeVid = deckMap?.get(activeKey) ?? null;

        if (activeSlot === 'A') meta.clipIdA = evalRes.clip.id;
        else meta.clipIdB = evalRes.clip.id;

        if (currentActiveUrl !== desiredUrl) {
          if (activeSlot === 'A') meta.urlA = desiredUrl;
          else meta.urlB = desiredUrl;
          pendingSeeksRef.current.set(activeKey, {
            time: evalRes.sourceTime,
            rate: evalRes.playbackRate,
            autoPlay: playing,
          });
          uiChanged = true;
        } else if (activeVid) {
          if ('preservesPitch' in activeVid) {
            (activeVid as HTMLVideoElement & { preservesPitch: boolean }).preservesPitch = true;
          }
          const clipStemBundle = stemsMap[evalRes.clip.source];
          const clipHasStemAudio =
            layer.stemMode !== 'full' &&
            clipStemBundle?.status === 'ready' &&
            Boolean(
              layer.stemMode === 'acapella'
                ? clipStemBundle.acapellaPath
                : clipStemBundle.instrumentalPath
            );
          const audioGain = getLayerAudioGain(layer.index);
          // Mute raw video audio when this layer is playing its separated VDJ Acapella/Instrumental stem
          activeVid.muted = clipHasStemAudio || audioGain.muted;
          if (!activeVid.muted) activeVid.volume = audioGain.volume;

          if (activeVid.readyState >= 1) {
            const drift = activeVid.currentTime - evalRes.sourceTime;
            const absDrift = Math.abs(drift);

            if (forceSeek || (!playing && absDrift > 0.025) || (playing && absDrift > 0.35)) {
              // Large jump, scrub, or paused frame-step: seek directly
              activeVid.playbackRate = evalRes.playbackRate;
              try {
                activeVid.currentTime = Math.max(0, evalRes.sourceTime);
              } catch {
                // ignore
              }
            } else if (playing && absDrift > 0.045) {
              // Micro-drift correction: gently nudge playbackRate ±5% so video glides into sync with ZERO seek stutter!
              const nudge = drift > 0 ? 0.95 : 1.05;
              const nudgedRate = clamp(evalRes.playbackRate * nudge, 0.1, 8.0);
              if (Math.abs(activeVid.playbackRate - nudgedRate) > 0.005) {
                activeVid.playbackRate = nudgedRate;
              }
            } else {
              if (Math.abs(activeVid.playbackRate - evalRes.playbackRate) > 0.01) {
                activeVid.playbackRate = evalRes.playbackRate;
              }
            }

            if (playing && activeVid.paused) {
              activeVid.play().catch(() => {});
            } else if (!playing && !activeVid.paused) {
              activeVid.pause();
            }
          } else {
            pendingSeeksRef.current.set(activeKey, {
              time: evalRes.sourceTime,
              rate: evalRes.playbackRate,
              autoPlay: playing,
            });
          }
        }

        // Lookahead Pre-Cue: Park the standby deck on the NEXT upcoming clip's exact first frame!
        const nextStandby: DeckSlot = activeSlot === 'A' ? 'B' : 'A';
        const nextStandbyKey = deckKey(layer.index, nextStandby);
        const upcoming = findNextUpcomingClip(
          layer.index,
          evalRes.clip.pos + evalRes.clip.length,
          evalRes.clip.id
        );
        if (upcoming) {
          const nextUrl = resolvePlaybackUrl(upcoming.source);
          const curStandbyUrl = nextStandby === 'A' ? meta.urlA : meta.urlB;
          const curStandbyCued = nextStandby === 'A' ? meta.cuedTargetA : meta.cuedTargetB;
          const standbyVid = deckMap?.get(nextStandbyKey) ?? null;

          if (standbyVid && !standbyVid.paused) {
            standbyVid.pause();
            standbyVid.muted = true;
          }

          if (curStandbyUrl !== nextUrl) {
            if (nextStandby === 'A') {
              meta.urlA = nextUrl;
              meta.clipIdA = upcoming.id;
              meta.cuedTargetA = { clipId: upcoming.id, sourcepos: upcoming.sourcepos };
            } else {
              meta.urlB = nextUrl;
              meta.clipIdB = upcoming.id;
              meta.cuedTargetB = { clipId: upcoming.id, sourcepos: upcoming.sourcepos };
            }
            pendingSeeksRef.current.set(nextStandbyKey, {
              time: upcoming.sourcepos,
              rate: getClipPlaybackRate(upcoming),
              autoPlay: false,
            });
            uiChanged = true;
          } else if (
            justSwapped ||
            !curStandbyCued ||
            curStandbyCued.clipId !== upcoming.id ||
            Math.abs(curStandbyCued.sourcepos - upcoming.sourcepos) > 0.02
          ) {
            if (nextStandby === 'A') {
              meta.clipIdA = upcoming.id;
              meta.cuedTargetA = { clipId: upcoming.id, sourcepos: upcoming.sourcepos };
            } else {
              meta.clipIdB = upcoming.id;
              meta.cuedTargetB = { clipId: upcoming.id, sourcepos: upcoming.sourcepos };
            }
            if (standbyVid && standbyVid.readyState >= 1) {
              standbyVid.muted = true;
              standbyVid.playbackRate = getClipPlaybackRate(upcoming);
              try {
                standbyVid.currentTime = Math.max(0, upcoming.sourcepos);
              } catch {
                // ignore
              }
            }
          }
        }
      }

      if (uiChanged) {
        const snapshot: Record<number, LayerDeckRenderState> = {};
        for (const [idx, m] of internalDecksRef.current.entries()) {
          snapshot[idx] = {
            activeSlot: m.activeSlot,
            urlA: m.urlA,
            urlB: m.urlB,
            activeHasClip: m.activeHasClip,
          };
        }
        setLayerDecks(snapshot);
      }

      // Sync per-layer companion Stem Audio elements (so V1 can play Acapella while V2 plays Instrumental!)
      let stemUrlsChanged = false;
      const nextStemUrls: Record<number, string | null> = { ...layerStemUrlsRef.current };
      const stemAudioMap = layerStemAudioRefs.current;

      for (const layer of videoLayers) {
        const ev = activeByLayer.get(layer.index);
        const gain = getLayerAudioGain(layer.index);
        let desiredUrl: string | null = null;

        if (ev && !gain.muted && layer.stemMode !== 'full' && window.vdjApi) {
          const bundle = stemsMap[ev.clip.source];
          const stemPath =
            bundle?.status === 'ready'
              ? layer.stemMode === 'acapella'
                ? bundle.acapellaPath
                : bundle.instrumentalPath
              : null;
          if (stemPath) {
            desiredUrl = window.vdjApi.toMediaUrl(stemPath);
          }
        }

        if ((nextStemUrls[layer.index] ?? null) !== desiredUrl) {
          nextStemUrls[layer.index] = desiredUrl;
          stemUrlsChanged = true;
          if (desiredUrl && ev) {
            pendingLayerStemSeeksRef.current.set(layer.index, {
              time: ev.sourceTime,
              rate: ev.playbackRate,
            });
          }
        }

        const stemEl = stemAudioMap?.get(layer.index);
        if (!stemEl) continue;

        if (!desiredUrl || !ev) {
          stemEl.muted = true;
          if (!stemEl.paused) stemEl.pause();
        } else {
          if ('preservesPitch' in stemEl) {
            (stemEl as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
          }
          stemEl.muted = false;
          stemEl.volume = gain.volume;
          if (stemEl.readyState >= 1) {
            const drift = Math.abs(stemEl.currentTime - ev.sourceTime);
            if (forceSeek || drift > (playing ? 0.14 : 0.03)) {
              stemEl.playbackRate = ev.playbackRate;
              try {
                stemEl.currentTime = Math.max(0, ev.sourceTime);
              } catch {
                // ignore
              }
            } else if (Math.abs(stemEl.playbackRate - ev.playbackRate) > 0.01) {
              stemEl.playbackRate = ev.playbackRate;
            }
            if (playing && stemEl.paused) {
              stemEl.play().catch(() => {});
            } else if (!playing && !stemEl.paused) {
              stemEl.pause();
            }
          }
        }
      }

      if (stemUrlsChanged) {
        layerStemUrlsRef.current = nextStemUrls;
        setLayerStemUrls(nextStemUrls);
      }
    },
    [
      videoClips,
      videoLayers,
      layerDeckRefs,
      layerStemAudioRefs,
      stemsMap,
      resolvePlaybackUrl,
      getLayerAudioGain,
      findNextUpcomingClip,
    ]
  );

  // Apply pending seek when a deck's <video> metadata finishes loading
  useEffect(() => {
    const deckMap = layerDeckRefs.current;
    if (!deckMap) return;
    const cleanups: (() => void)[] = [];

    for (const [key, vid] of deckMap.entries()) {
      const onLoaded = () => {
        const pending = pendingSeeksRef.current.get(key);
        if (!pending) return;
        const [layerStr, slot] = key.split(':');
        const layerIdx = Number(layerStr);
        const meta = internalDecksRef.current.get(layerIdx);
        const isActiveSlot = meta?.activeSlot === slot && meta?.activeHasClip;

        if ('preservesPitch' in vid) {
          (vid as HTMLVideoElement & { preservesPitch: boolean }).preservesPitch = true;
        }
        vid.playbackRate = pending.rate;
        try {
          vid.currentTime = Math.max(0, pending.time);
        } catch {
          // ignore
        }
        pendingSeeksRef.current.delete(key);

        if (isActiveSlot) {
          const audioGain = getLayerAudioGain(layerIdx);
          const hasLayerStemAudio = Boolean(layerStemUrlsRef.current[layerIdx]);
          vid.muted = hasLayerStemAudio || audioGain.muted;
          if (!vid.muted) vid.volume = audioGain.volume;
          if (isPlayingRef.current) {
            vid.play().catch(() => {});
          } else if (!vid.paused) {
            vid.pause();
          }
        } else {
          vid.muted = true;
          if (!vid.paused) vid.pause();
        }
      };
      vid.addEventListener('loadedmetadata', onLoaded);
      cleanups.push(() => vid.removeEventListener('loadedmetadata', onLoaded));
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [layerDecks, videoLayers, layerDeckRefs, getLayerAudioGain]);

  // Apply pending seek once any per-layer stem audio metadata loads
  useEffect(() => {
    const map = layerStemAudioRefs.current;
    if (!map) return;
    const cleanups: (() => void)[] = [];
    for (const [layerIdx, el] of map.entries()) {
      const onLoaded = () => {
        const pending = pendingLayerStemSeeksRef.current.get(layerIdx);
        if (!pending) return;
        if ('preservesPitch' in el) {
          (el as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
        }
        el.playbackRate = pending.rate;
        try {
          el.currentTime = Math.max(0, pending.time);
        } catch {
          // ignore
        }
        pendingLayerStemSeeksRef.current.delete(layerIdx);
        const gain = getLayerAudioGain(layerIdx);
        el.muted = gain.muted;
        if (!gain.muted) el.volume = gain.volume;
        if (isPlayingRef.current && !gain.muted) {
          el.play().catch(() => {});
        } else if (!el.paused) {
          el.pause();
        }
      };
      el.addEventListener('loadedmetadata', onLoaded);
      cleanups.push(() => el.removeEventListener('loadedmetadata', onLoaded));
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [layerStemUrls, videoLayers, layerStemAudioRefs, getLayerAudioGain]);

  const seek = useCallback(
    (time: number) => {
      const clamped = clamp(time, 0, Math.max(0.01, duration || 300));
      currentTimeRef.current = clamped;
      resetLoopTracker(loopTrackerRef.current);
      setLoopProgress(null);
      setCurrentTime(clamped);

      const media = baseAudioRef.current;
      if (media && media.readyState >= 1) {
        try {
          media.currentTime = clamped;
        } catch {
          // ignore
        }
      }
      syncBaseStemElements(clamped, isPlayingRef.current, true);
      syncAllLayerVideos(clamped, isPlayingRef.current, true);
    },
    [duration, baseAudioRef, syncBaseStemElements, syncAllLayerVideos]
  );

  const play = useCallback(() => {
    if (isPlayingRef.current) return;
    isPlayingRef.current = true;
    lastFrameTsRef.current = performance.now();
    setIsPlaying(true);

    const media = baseAudioRef.current;
    if (media && baseSourcePath && !baseSourcePath.toLowerCase().endsWith('.vdjcache')) {
      try {
        if (Math.abs(media.currentTime - currentTimeRef.current) > 0.15) {
          media.currentTime = currentTimeRef.current;
        }
        media.play().catch(() => {});
      } catch {
        // ignore
      }
    }
    syncBaseStemElements(currentTimeRef.current, true, true);
    syncAllLayerVideos(currentTimeRef.current, true, true);
  }, [baseAudioRef, baseSourcePath, syncBaseStemElements, syncAllLayerVideos]);

  const pause = useCallback(() => {
    isPlayingRef.current = false;
    lastFrameTsRef.current = null;
    setIsPlaying(false);

    const media = baseAudioRef.current;
    if (media && !media.paused) media.pause();
    const aca = baseAcapellaRef.current;
    if (aca && !aca.paused) aca.pause();
    const inst = baseInstrumentalRef.current;
    if (inst && !inst.paused) inst.pause();
    const stemMap = layerStemAudioRefs.current;
    if (stemMap) {
      for (const el of stemMap.values()) {
        if (!el.paused) el.pause();
      }
    }
    const deckMap = layerDeckRefs.current;
    if (deckMap) {
      for (const vid of deckMap.values()) {
        if (!vid.paused) vid.pause();
      }
    }
  }, [baseAudioRef, baseAcapellaRef, baseInstrumentalRef, layerStemAudioRefs, layerDeckRefs]);

  const togglePlay = useCallback(() => {
    if (isPlayingRef.current) pause();
    else play();
  }, [play, pause]);

  // Apply base & active-deck audio gains whenever mixer or stem controls change
  useEffect(() => {
    syncBaseStemElements(currentTime, isPlayingRef.current, false);
    const deckMap = layerDeckRefs.current;
    if (deckMap) {
      for (const [key, vid] of deckMap.entries()) {
        const [layerStr, slot] = key.split(':');
        const layerIdx = Number(layerStr);
        const meta = internalDecksRef.current.get(layerIdx);
        if (meta && meta.activeSlot === slot && meta.activeHasClip) {
          const layer = videoLayers.find((l) => l.index === layerIdx);
          const clipId = slot === 'A' ? meta.clipIdA : meta.clipIdB;
          const activeClip = videoClips.find((c) => c.id === clipId);
          const bundle = activeClip ? stemsMap[activeClip.source] : undefined;
          const usesClipStem =
            Boolean(layer && layer.stemMode !== 'full') &&
            bundle?.status === 'ready' &&
            Boolean(
              layer?.stemMode === 'acapella' ? bundle.acapellaPath : bundle.instrumentalPath
            );
          const g = getLayerAudioGain(layerIdx);
          vid.muted = usesClipStem || g.muted;
          if (!vid.muted) vid.volume = g.volume;
        } else {
          vid.muted = true;
        }
      }
    }
  }, [
    currentTime,
    videoClips,
    videoLayers,
    stemsMap,
    layerDeckRefs,
    syncBaseStemElements,
    getLayerAudioGain,
  ]);

  // Re-sync decks immediately when clips, layers, proxy cache, or stem mode changes!
  useEffect(() => {
    syncBaseStemElements(currentTimeRef.current, isPlayingRef.current, !isPlayingRef.current);
    syncAllLayerVideos(currentTimeRef.current, isPlayingRef.current, !isPlayingRef.current);
  }, [
    videoClips,
    videoLayers,
    useCachedProxies,
    cacheSummary,
    stemsMap,
    baseStemMode,
    syncBaseStemElements,
    syncAllLayerVideos,
  ]);

  // Reset loop tracker if the user edits loop repeat counts or bounds
  useEffect(() => {
    resetLoopTracker(loopTrackerRef.current);
    setLoopProgress(null);
  }, [audioEdits]);

  // Main animation frame playback loop
  useEffect(() => {
    let rafId = 0;
    const tick = (now: number) => {
      if (isPlayingRef.current) {
        const media = baseAudioRef.current;
        const canDriveFromMedia =
          media &&
          !media.paused &&
          media.readyState >= 2 &&
          !baseSourcePath.toLowerCase().endsWith('.vdjcache');

        let t = currentTimeRef.current;
        if (canDriveFromMedia) {
          t = media.currentTime;
        } else {
          const dt = lastFrameTsRef.current ? (now - lastFrameTsRef.current) / 1000 : 0;
          t = currentTimeRef.current + Math.min(0.1, Math.max(0, dt));
        }
        lastFrameTsRef.current = now;

        let didJump = false;

        if (previewEdited) {
          const cutEdit = audioEdits.find(
            (e) => e.kind === 'cut' && t >= e.pos && t < e.pos + e.length - 0.02
          );
          if (cutEdit) {
            t = cutEdit.pos + cutEdit.length;
            didJump = true;
            if (media && media.readyState >= 1) {
              try {
                media.currentTime = t;
              } catch {
                // ignore
              }
            }
          }

          const loopStep = stepTrackCleanerLoops(
            audioEdits,
            t,
            currentTimeRef.current,
            loopTrackerRef.current
          );
          if (loopStep.jumpToTime !== null) {
            t = loopStep.jumpToTime;
            didJump = true;
            if (media && media.readyState >= 1) {
              try {
                media.currentTime = t;
              } catch {
                // ignore
              }
            }
            setLoopProgress(loopStep.progress);
          } else if (loopStep.holdingForSeek) {
            t = currentTimeRef.current;
            setLoopProgress(loopStep.progress);
          } else {
            setLoopProgress((prev) => {
              const next = loopStep.progress;
              if (
                prev?.editId === next?.editId &&
                prev?.iteration === next?.iteration &&
                prev?.total === next?.total
              ) {
                return prev;
              }
              return next;
            });
          }
        }

        if (duration > 0 && t >= duration) {
          t = duration;
          pause();
        }

        currentTimeRef.current = t;
        setCurrentTime(t);
        syncBaseStemElements(t, isPlayingRef.current, didJump);
        syncAllLayerVideos(t, isPlayingRef.current, didJump);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    audioEdits,
    baseAudioRef,
    baseSourcePath,
    duration,
    pause,
    previewEdited,
    syncBaseStemElements,
    syncAllLayerVideos,
  ]);

  const topVisibleEval = evaluateVideoAtTime(videoClips, currentTime, hiddenLayers);
  const allLayersMap = evaluateAllLayersAtTime(videoClips, currentTime);
  const activeLayerClips: Record<number, VideoEditClip | null> = {};
  for (const l of videoLayers) {
    activeLayerClips[l.index] = allLayersMap.get(l.index)?.clip ?? null;
  }
  const activeAudioEdits = evaluateAudioEditsAtTime(audioEdits, currentTime);

  return {
    currentTime,
    isPlaying,
    activeVideoClip: topVisibleEval?.clip ?? null,
    layerDecks,
    activeLayerClips,
    layerStemUrls,
    activeAudioEdits,
    loopProgress,
    seek,
    play,
    pause,
    togglePlay,
  };
}
