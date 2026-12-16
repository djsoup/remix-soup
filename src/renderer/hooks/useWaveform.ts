import { useEffect, useState } from 'react';

export interface WaveformData {
  peaks: Float32Array;
  duration: number;
  loading: boolean;
  error: string | null;
}

const PEAK_BUCKETS = 2400;
const waveformCache = new Map<string, { peaks: Float32Array; duration: number }>();

/**
 * Decodes audio peaks for a local media file via the custom media:// protocol.
 * Falls back cleanly if the file cannot be Web-Audio decoded (e.g. .vdjcache).
 */
export function useWaveform(mediaPath: string, fallbackDuration = 0): WaveformData {
  const [state, setState] = useState<WaveformData>({
    peaks: new Float32Array(0),
    duration: fallbackDuration,
    loading: false,
    error: null,
  });

  useEffect(() => {
    if (!mediaPath || !window.vdjApi) {
      setState({ peaks: new Float32Array(0), duration: fallbackDuration, loading: false, error: null });
      return;
    }

    const cached = waveformCache.get(mediaPath);
    if (cached) {
      setState({ peaks: cached.peaks, duration: cached.duration, loading: false, error: null });
      return;
    }

    // Skip decoding proprietary .vdjcache containers directly
    if (mediaPath.toLowerCase().endsWith('.vdjcache')) {
      setState({
        peaks: new Float32Array(0),
        duration: fallbackDuration,
        loading: false,
        error: 'VirtualDJ cache source (.vdjcache) — relink an MP3/MP4 to render waveform & audio preview.',
      });
      return;
    }

    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: null }));

    const controller = new AbortController();
    const url = window.vdjApi.toMediaUrl(mediaPath);

    (async () => {
      try {
        // Avoid decoding giant >250MB videos fully into memory for waveform alone
        const stat = await window.vdjApi!.statFile(mediaPath);
        if (!stat.exists) {
          if (!cancelled) {
            setState({
              peaks: new Float32Array(0),
              duration: fallbackDuration,
              loading: false,
              error: 'Source media file not found on disk.',
            });
          }
          return;
        }
        if (stat.size > 260 * 1024 * 1024) {
          if (!cancelled) {
            setState({
              peaks: new Float32Array(0),
              duration: fallbackDuration,
              loading: false,
              error: null,
            });
          }
          return;
        }

        const resp = await fetch(url, { signal: controller.signal });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const arrayBuf = await resp.arrayBuffer();
        if (cancelled) return;

        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        try {
          const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
          if (cancelled) return;

          const ch0 = audioBuf.getChannelData(0);
          const ch1 = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : ch0;
          const samplesPerBucket = Math.max(1, Math.floor(ch0.length / PEAK_BUCKETS));
          const bucketCount = Math.min(PEAK_BUCKETS, Math.ceil(ch0.length / samplesPerBucket));
          const peaks = new Float32Array(bucketCount);

          for (let i = 0; i < bucketCount; i++) {
            const start = i * samplesPerBucket;
            const end = Math.min(ch0.length, start + samplesPerBucket);
            let maxAmp = 0;
            // Stride sampling for fast extraction
            const stride = Math.max(1, Math.floor((end - start) / 64));
            for (let s = start; s < end; s += stride) {
              const v = Math.max(Math.abs(ch0[s]), Math.abs(ch1[s]));
              if (v > maxAmp) maxAmp = v;
            }
            peaks[i] = maxAmp;
          }

          waveformCache.set(mediaPath, { peaks, duration: audioBuf.duration });
          setState({
            peaks,
            duration: audioBuf.duration,
            loading: false,
            error: null,
          });
        } finally {
          ctx.close().catch(() => {});
        }
      } catch (err) {
        if (cancelled) return;
        setState({
          peaks: new Float32Array(0),
          duration: fallbackDuration,
          loading: false,
          error: err instanceof Error ? err.message : 'Waveform decode unavailable',
        });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [mediaPath, fallbackDuration]);

  return state;
}
