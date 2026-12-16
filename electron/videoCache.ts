import { app } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn, execSync, type ChildProcess } from 'child_process';

export type CacheQuality = '540p' | '720p' | '1080p';

export type CacheItemStatus = 'idle' | 'queued' | 'caching' | 'ready' | 'error';

export interface VideoCacheEntry {
  sourcePath: string;
  proxyPath: string | null;
  status: CacheItemStatus;
  progress: number; // 0..100
  proxySizeBytes: number;
  quality: CacheQuality;
  error?: string;
}

export interface VideoCacheSummary {
  ffmpegAvailable: boolean;
  ffmpegPath: string | null;
  cacheDir: string;
  quality: CacheQuality;
  totalFiles: number;
  totalBytes: number;
  entries: Record<string, VideoCacheEntry>;
}

const QUALITY_HEIGHT: Record<CacheQuality, number> = {
  '540p': 540,
  '720p': 720,
  '1080p': 1080,
};

function findFfmpegBinary(): string | null {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');

    // 1. Prefer real WinGet FFmpeg binaries first (avoids WindowsApps reparse-point spawn quirks)
    const wingetPkgs = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(wingetPkgs)) {
      try {
        for (const dir of fs.readdirSync(wingetPkgs)) {
          if (!dir.toLowerCase().includes('ffmpeg')) continue;
          const base = path.join(wingetPkgs, dir);
          for (const sub of fs.readdirSync(base)) {
            const candidate = path.join(base, sub, 'bin', 'ffmpeg.exe');
            if (fs.existsSync(candidate)) return candidate;
          }
        }
      } catch {
        // ignore
      }
    }

    // 2. Check PATH via where.exe (preferring non-WindowsApps first)
    try {
      const out = execSync('where.exe ffmpeg', {
        encoding: 'utf8',
        timeout: 2000,
        windowsHide: true,
      });
      const paths = out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.toLowerCase().endsWith('ffmpeg.exe') && fs.existsSync(l));
      const direct = paths.find((p) => !p.toLowerCase().includes('windowsapps'));
      if (direct) return direct;
      if (paths.length > 0) return paths[0];
    } catch {
      // continue
    }

    const winApps = path.join(localAppData, 'Microsoft', 'WindowsApps', 'ffmpeg.exe');
    if (fs.existsSync(winApps)) return winApps;

    return null;
  }

  try {
    const out = execSync('which ffmpeg', { encoding: 'utf8', timeout: 2000 }).trim();
    if (out && fs.existsSync(out)) return out;
  } catch {
    // ignore
  }
  return null;
}

function parseFfmpegTimeToSeconds(line: string): number | null {
  const m = /time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(line);
  if (!m) return null;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

function parseFfmpegDurationToSeconds(line: string): number | null {
  const m = /Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(line);
  if (!m) return null;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

export class VideoCacheManager {
  private ffmpegPath: string | null;
  private cacheDir: string;
  private quality: CacheQuality = '720p';
  private entries = new Map<string, VideoCacheEntry>();
  private queue: string[] = [];
  private activeSource: string | null = null;
  private activeProc: ChildProcess | null = null;
  private onChange: (summary: VideoCacheSummary) => void;

  constructor(onChange: (summary: VideoCacheSummary) => void) {
    this.onChange = onChange;
    this.ffmpegPath = findFfmpegBinary();
    const baseData = app?.getPath ? app.getPath('userData') : path.join(os.tmpdir(), 'VDJVideoNLE');
    this.cacheDir = path.join(baseData, 'video-cache');
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  public setQuality(quality: CacheQuality): VideoCacheSummary {
    if (this.quality !== quality) {
      this.quality = quality;
      // Re-evaluate existing tracked entries for the new quality tier
      const sources = Array.from(this.entries.keys());
      this.cancelQueue();
      this.entries.clear();
      for (const s of sources) {
        this.checkOrRegister(s);
      }
      this.emitChange();
    }
    return this.getSummary();
  }

  private computeProxyPath(sourcePath: string): { proxyPath: string; exists: boolean; size: number } | null {
    try {
      const st = fs.statSync(sourcePath);
      const key = `${path.normalize(sourcePath).toLowerCase()}|${st.size}|${Math.floor(st.mtimeMs)}|${this.quality}|v1`;
      const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 20);
      const proxyPath = path.join(this.cacheDir, `proxy_${this.quality}_${hash}.mp4`);
      if (fs.existsSync(proxyPath)) {
        const pst = fs.statSync(proxyPath);
        if (pst.size > 4096) {
          return { proxyPath, exists: true, size: pst.size };
        }
      }
      return { proxyPath, exists: false, size: 0 };
    } catch {
      return null;
    }
  }

  private checkOrRegister(sourcePath: string): VideoCacheEntry {
    const info = this.computeProxyPath(sourcePath);
    if (!info) {
      const errEntry: VideoCacheEntry = {
        sourcePath,
        proxyPath: null,
        status: 'error',
        progress: 0,
        proxySizeBytes: 0,
        quality: this.quality,
        error: 'Source file not found on disk',
      };
      this.entries.set(sourcePath, errEntry);
      return errEntry;
    }

    if (info.exists) {
      const readyEntry: VideoCacheEntry = {
        sourcePath,
        proxyPath: info.proxyPath,
        status: 'ready',
        progress: 100,
        proxySizeBytes: info.size,
        quality: this.quality,
      };
      this.entries.set(sourcePath, readyEntry);
      return readyEntry;
    }

    const existing = this.entries.get(sourcePath);
    if (existing && (existing.status === 'queued' || existing.status === 'caching')) {
      return existing;
    }

    const idleEntry: VideoCacheEntry = {
      sourcePath,
      proxyPath: null,
      status: 'idle',
      progress: 0,
      proxySizeBytes: 0,
      quality: this.quality,
    };
    this.entries.set(sourcePath, idleEntry);
    return idleEntry;
  }

  public requestCache(sourcePaths: string[]): VideoCacheSummary {
    for (const rawPath of sourcePaths) {
      if (!rawPath) continue;
      const entry = this.checkOrRegister(rawPath);
      if (entry.status === 'ready') continue;
      if (!this.ffmpegPath) {
        entry.status = 'error';
        entry.error = 'FFmpeg not found on system';
        continue;
      }
      if (entry.status !== 'caching' && entry.status !== 'queued') {
        entry.status = 'queued';
        entry.progress = 0;
        entry.error = undefined;
        if (!this.queue.includes(rawPath)) {
          this.queue.push(rawPath);
        }
      }
    }
    this.emitChange();
    this.pumpQueue();
    return this.getSummary();
  }

  public inspectSources(sourcePaths: string[]): VideoCacheSummary {
    for (const rawPath of sourcePaths) {
      if (!rawPath) continue;
      this.checkOrRegister(rawPath);
    }
    this.emitChange();
    return this.getSummary();
  }

  public cancelQueue(): VideoCacheSummary {
    this.queue = [];
    if (this.activeProc) {
      try {
        this.activeProc.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.activeProc = null;
    }
    if (this.activeSource) {
      const entry = this.entries.get(this.activeSource);
      if (entry && entry.status === 'caching') {
        entry.status = 'idle';
        entry.progress = 0;
      }
      this.activeSource = null;
    }
    for (const entry of this.entries.values()) {
      if (entry.status === 'queued') {
        entry.status = 'idle';
      }
    }
    this.emitChange();
    return this.getSummary();
  }

  public clearCache(): VideoCacheSummary {
    this.cancelQueue();
    try {
      if (fs.existsSync(this.cacheDir)) {
        for (const f of fs.readdirSync(this.cacheDir)) {
          try {
            fs.unlinkSync(path.join(this.cacheDir, f));
          } catch {
            // ignore locked files
          }
        }
      }
    } catch {
      // ignore
    }
    for (const entry of this.entries.values()) {
      entry.status = 'idle';
      entry.proxyPath = null;
      entry.progress = 0;
      entry.proxySizeBytes = 0;
      entry.error = undefined;
    }
    this.emitChange();
    return this.getSummary();
  }

  private pumpQueue(): void {
    if (this.activeProc || this.queue.length === 0 || !this.ffmpegPath) return;

    const nextSource = this.queue.shift()!;
    const info = this.computeProxyPath(nextSource);
    const entry = this.entries.get(nextSource);
    if (!info || !entry) {
      this.pumpQueue();
      return;
    }

    if (info.exists) {
      entry.status = 'ready';
      entry.proxyPath = info.proxyPath;
      entry.progress = 100;
      entry.proxySizeBytes = info.size;
      this.emitChange();
      this.pumpQueue();
      return;
    }

    const tmpPath = `${info.proxyPath}.tmp.mp4`;
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }

    this.activeSource = nextSource;
    entry.status = 'caching';
    entry.progress = 1;
    entry.error = undefined;
    this.emitChange();

    const targetH = QUALITY_HEIGHT[this.quality];
    // Ultra-fast-seeking edit proxy: short GOP (-g 10 => keyframe every ~0.33s), zero B-frames (-bf 0),
    // fastdecode tune, hardware-friendly yuv420p, moov faststart, and clean AAC audio for sync monitoring!
    const args = [
      '-y',
      '-hide_banner',
      '-i',
      nextSource,
      '-vf',
      `scale=-2:'min(${targetH},ih)'`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-tune',
      'fastdecode',
      '-g',
      '10',
      '-keyint_min',
      '10',
      '-bf',
      '0',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '22',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      tmpPath,
    ];

    const proc = spawn(this.ffmpegPath, args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    this.activeProc = proc;

    let totalDuration = 0;
    let lastEmitTs = 0;
    let lastStderrLine = '';

    proc.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      const lines = text.split(/[\r\n]+/);
      for (const line of lines) {
        if (line.trim()) lastStderrLine = line.trim();
        if (totalDuration <= 0) {
          const d = parseFfmpegDurationToSeconds(line);
          if (d && d > 0) totalDuration = d;
        }
        const cur = parseFfmpegTimeToSeconds(line);
        if (cur !== null && totalDuration > 0) {
          const pct = Math.max(1, Math.min(99, Math.round((cur / totalDuration) * 100)));
          const now = Date.now();
          if (pct !== entry.progress && now - lastEmitTs >= 250) {
            entry.progress = pct;
            lastEmitTs = now;
            this.emitChange();
          }
        }
      }
    });

    proc.on('close', (code) => {
      const wasActive = this.activeProc === proc;
      if (wasActive) {
        this.activeProc = null;
        this.activeSource = null;
      }

      if (code === 0 && fs.existsSync(tmpPath)) {
        try {
          fs.renameSync(tmpPath, info.proxyPath);
          const pst = fs.statSync(info.proxyPath);
          entry.status = 'ready';
          entry.proxyPath = info.proxyPath;
          entry.progress = 100;
          entry.proxySizeBytes = pst.size;
          entry.error = undefined;
        } catch (err) {
          entry.status = 'error';
          entry.error = err instanceof Error ? err.message : 'Failed to finalize cache file';
        }
      } else {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // ignore
        }
        if (entry.status === 'caching') {
          entry.status = 'error';
          entry.progress = 0;
          entry.error = lastStderrLine || `FFmpeg exited with code ${code}`;
        }
      }

      this.emitChange();
      this.pumpQueue();
    });

    proc.on('error', (err) => {
      if (this.activeProc === proc) {
        this.activeProc = null;
        this.activeSource = null;
      }
      entry.status = 'error';
      entry.error = err.message;
      this.emitChange();
      this.pumpQueue();
    });
  }

  public getSummary(): VideoCacheSummary {
    let totalFiles = 0;
    let totalBytes = 0;
    try {
      if (fs.existsSync(this.cacheDir)) {
        for (const f of fs.readdirSync(this.cacheDir)) {
          if (!f.endsWith('.mp4') || f.endsWith('.tmp.mp4')) continue;
          try {
            const st = fs.statSync(path.join(this.cacheDir, f));
            totalFiles++;
            totalBytes += st.size;
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore
    }

    const entriesObj: Record<string, VideoCacheEntry> = {};
    for (const [k, v] of this.entries.entries()) {
      entriesObj[k] = { ...v };
    }

    return {
      ffmpegAvailable: Boolean(this.ffmpegPath),
      ffmpegPath: this.ffmpegPath,
      cacheDir: this.cacheDir,
      quality: this.quality,
      totalFiles,
      totalBytes,
      entries: entriesObj,
    };
  }

  private emitChange(): void {
    this.onChange(this.getSummary());
  }
}
