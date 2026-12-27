import { useEffect, useState } from 'react';

export const WAVEFORM_PEAKS_PER_SEC = 100; // 10ms resolution for razor-sharp waveform sync!

export interface WaveformEntry {
  peaks: Float32Array;
  peaksPerSec: number;
  duration: number;
  loading: boolean;
  error: string | null;
}

const MAX_WAVEFORM_CACHE_ENTRIES = 24;
const memoryCache = new Map<string, WaveformEntry>();
const inflight = new Map<string, Promise<WaveformEntry>>();

function getCachedWaveform(key: string): WaveformEntry | undefined {
  const entry = memoryCache.get(key);
  if (!entry) return undefined;
  // Refresh LRU recency
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  return entry;
}

function setCachedWaveform(key: string, entry: WaveformEntry): void {
  if (entry.error) return;
  memoryCache.delete(key);
  while (memoryCache.size >= MAX_WAVEFORM_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, entry);
}

// Decode one file at a time to avoid RAM spikes on multi-video remix timelines
let decodeQueue: Promise<void> = Promise.resolve();

async function decodeMediaPeaks(mediaPath: string): Promise<WaveformEntry> {
  const existing = getCachedWaveform(mediaPath);
  if (existing && !existing.loading) return existing;

  const running = inflight.get(mediaPath);
  if (running) return running;

  if (!mediaPath || !window.vdjApi) {
    return {
      peaks: new Float32Array(0),
      peaksPerSec: WAVEFORM_PEAKS_PER_SEC,
      duration: 0,
      loading: false,
      error: null,
    };
  }

  if (mediaPath.toLowerCase().endsWith('.vdjcache')) {
    return {
      peaks: new Float32Array(0),
      peaksPerSec: WAVEFORM_PEAKS_PER_SEC,
      duration: 0,
      loading: false,
      error:
        'VirtualDJ cache source (.vdjcache) — relink an MP3/MP4 to render waveform & audio preview.',
    };
  }

  const job = new Promise<WaveformEntry>((resolve) => {
    decodeQueue = decodeQueue
      .then(async () => {
        try {
          const stat = await window.vdjApi!.statFile(mediaPath);
          if (!stat.exists) {
            resolve({
              peaks: new Float32Array(0),
              peaksPerSec: WAVEFORM_PEAKS_PER_SEC,
              duration: 0,
              loading: false,
              error: 'Media file not found on disk.',
            });
            return;
          }

          if (stat.size > 450 * 1024 * 1024) {
            resolve({
              peaks: new Float32Array(0),
              peaksPerSec: WAVEFORM_PEAKS_PER_SEC,
              duration: 0,
              loading: false,
              error: 'File > 450MB — waveform decode skipped to conserve memory.',
            });
            return;
          }

          const url = window.vdjApi!.toMediaUrl(mediaPath);
          const resp = await fetch(url);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const arrayBuf = await resp.arrayBuffer();

          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          const ctx = new AudioCtx();
          try {
            const audioBuf = await ctx.decodeAudioData(arrayBuf);
            const ch0 = audioBuf.getChannelData(0);
            const ch1 = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : ch0;
            const totalBins = Math.max(
              1,
              Math.ceil(audioBuf.duration * WAVEFORM_PEAKS_PER_SEC)
            );
            const samplesPerBin = Math.max(1, audioBuf.sampleRate / WAVEFORM_PEAKS_PER_SEC);
            const peaks = new Float32Array(totalBins);

            for (let b = 0; b < totalBins; b++) {
              const start = Math.floor(b * samplesPerBin);
              const end = Math.min(ch0.length, Math.floor((b + 1) * samplesPerBin));
              let maxAmp = 0;
              const stride = Math.max(1, Math.floor((end - start) / 40));
              for (let s = start; s < end; s += stride) {
                const v = Math.max(Math.abs(ch0[s]), Math.abs(ch1[s]));
                if (v > maxAmp) maxAmp = v;
              }
              peaks[b] = maxAmp;
            }

            const entry: WaveformEntry = {
              peaks,
              peaksPerSec: WAVEFORM_PEAKS_PER_SEC,
              duration: audioBuf.duration,
              loading: false,
              error: null,
            };
            setCachedWaveform(mediaPath, entry);
            resolve(entry);
          } finally {
            ctx.close().catch(() => {});
          }
        } catch (err) {
          resolve({
            peaks: new Float32Array(0),
            peaksPerSec: WAVEFORM_PEAKS_PER_SEC,
            duration: 0,
            loading: false,
            error: err instanceof Error ? err.message : 'Waveform decode unavailable',
          });
        } finally {
          inflight.delete(mediaPath);
        }
      })
      .catch(() => {});
  });

  inflight.set(mediaPath, job);
  return job;
}

/**
 * Decodes and caches 100Hz audio peak waveforms for any list of local media paths
 * (both the base remix audio track and all video clips on the timeline).
 */
export function useWaveformStore(mediaPaths: string[]): Record<string, WaveformEntry> {
  const uniquePaths = Array.from(new Set(mediaPaths.filter(Boolean)));
  const pathKey = uniquePaths.join('|');

  const [store, setStore] = useState<Record<string, WaveformEntry>>(() => {
    const init: Record<string, WaveformEntry> = {};
    for (const p of uniquePaths) {
      const c = getCachedWaveform(p);
      if (c) init[p] = c;
    }
    return init;
  });

  useEffect(() => {
    let cancelled = false;

    // Immediately populate cached or loading placeholders
    setStore((prev) => {
      const next: Record<string, WaveformEntry> = { ...prev };
      let changed = false;
      for (const p of uniquePaths) {
        const cached = getCachedWaveform(p);
        if (cached) {
          if (next[p] !== cached) {
            next[p] = cached;
            changed = true;
          }
        } else if (!next[p]) {
          next[p] = {
            peaks: new Float32Array(0),
            peaksPerSec: WAVEFORM_PEAKS_PER_SEC,
            duration: 0,
            loading: true,
            error: null,
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    for (const p of uniquePaths) {
      if (getCachedWaveform(p)) continue;
      decodeMediaPeaks(p).then((entry) => {
        if (cancelled) return;
        setStore((prev) => ({ ...prev, [p]: entry }));
      });
    }

    return () => {
      cancelled = true;
    };
  }, [pathKey]);

  return store;
}
