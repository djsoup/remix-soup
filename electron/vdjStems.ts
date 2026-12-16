import { app } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn, execFileSync, execSync } from 'child_process';

export type StemMode = 'full' | 'acapella' | 'instrumental';

export type StemStatus = 'none' | 'extracting' | 'ready' | 'error';

export interface StemBundleEntry {
  sourcePath: string;
  stemsFilePath: string | null;
  status: StemStatus;
  availableTracks: string[]; // e.g., ['vocal', 'hihat', 'bass', 'instruments', 'kick']
  acapellaPath: string | null;
  instrumentalPath: string | null;
  error?: string;
}

function findToolBinary(toolName: 'ffmpeg' | 'ffprobe'): string | null {
  const exe = process.platform === 'win32' ? `${toolName}.exe` : toolName;
  if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');

    // 1. Prefer real WinGet FFmpeg binaries first
    const wingetPkgs = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(wingetPkgs)) {
      try {
        for (const dir of fs.readdirSync(wingetPkgs)) {
          if (!dir.toLowerCase().includes('ffmpeg')) continue;
          const base = path.join(wingetPkgs, dir);
          for (const sub of fs.readdirSync(base)) {
            const candidate = path.join(base, sub, 'bin', exe);
            if (fs.existsSync(candidate)) return candidate;
          }
        }
      } catch {
        // ignore
      }
    }

    // 2. Check PATH via where.exe (preferring non-WindowsApps first)
    try {
      const out = execSync(`where.exe ${toolName}`, {
        encoding: 'utf8',
        timeout: 2000,
        windowsHide: true,
      });
      const paths = out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.toLowerCase().endsWith(exe) && fs.existsSync(l));
      const direct = paths.find((p) => !p.toLowerCase().includes('windowsapps'));
      if (direct) return direct;
      if (paths.length > 0) return paths[0];
    } catch {
      // continue
    }

    const winApps = path.join(localAppData, 'Microsoft', 'WindowsApps', exe);
    if (fs.existsSync(winApps)) return winApps;
    return null;
  }

  try {
    const out = execSync(`which ${toolName}`, { encoding: 'utf8', timeout: 2000 }).trim();
    if (out && fs.existsSync(out)) return out;
  } catch {
    // ignore
  }
  return null;
}

/**
 * Finds VirtualDJ's companion .vdjstems file for a given media source path.
 * VirtualDJ names stems `<fullFilename>.vdjstems` (e.g., `Track.mp3.vdjstems` or `Video.mp4.vdjstems`).
 */
export function findVdjStemsFile(sourcePath: string): string | null {
  if (!sourcePath) return null;
  const direct = `${sourcePath}.vdjstems`;
  try {
    if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
      return direct;
    }
  } catch {
    // ignore
  }

  // Fallback: stem file without media extension (e.g. `Track.vdjstems`)
  const parsed = path.parse(sourcePath);
  const alt = path.join(parsed.dir, `${parsed.name}.vdjstems`);
  try {
    if (fs.existsSync(alt) && fs.statSync(alt).isFile()) {
      return alt;
    }
  } catch {
    // ignore
  }

  return null;
}

interface ProbedAudioStream {
  audioIndex: number; // 0-based index among audio streams (0:a:X)
  title: string;
}

function probeVdjStemsStreams(
  ffprobePath: string,
  stemsFilePath: string
): ProbedAudioStream[] {
  try {
    const out = execFileSync(
      ffprobePath,
      [
        '-v',
        'error',
        '-select_streams',
        'a',
        '-show_entries',
        'stream=index:stream_tags=title',
        '-of',
        'json',
        stemsFilePath,
      ],
      { encoding: 'utf8', timeout: 8000, windowsHide: true }
    );
    const parsed = JSON.parse(out) as {
      streams?: Array<{ index?: number; tags?: { title?: string } }>;
    };
    const streams = parsed.streams ?? [];
    return streams.map((s, idx) => ({
      audioIndex: idx,
      title: (s.tags?.title ?? `stem_${idx}`).toLowerCase().trim(),
    }));
  } catch {
    // Fallback to standard VirtualDJ 2.0 5-stem order
    return [
      { audioIndex: 0, title: 'vocal' },
      { audioIndex: 1, title: 'hihat' },
      { audioIndex: 2, title: 'bass' },
      { audioIndex: 3, title: 'instruments' },
      { audioIndex: 4, title: 'kick' },
    ];
  }
}

function runFfmpeg(ffmpegPath: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderrTail = '';
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderrTail = chunk.toString('utf8').slice(-400);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderrTail || `FFmpeg exited with code ${code}`));
    });
  });
}

export class VdjStemsManager {
  private ffmpegPath: string | null;
  private ffprobePath: string | null;
  private cacheDir: string;
  private entries = new Map<string, StemBundleEntry>();
  private inflight = new Map<string, Promise<StemBundleEntry>>();
  private onChange: (entries: Record<string, StemBundleEntry>) => void;

  constructor(onChange: (entries: Record<string, StemBundleEntry>) => void) {
    this.onChange = onChange;
    this.ffmpegPath = findToolBinary('ffmpeg');
    this.ffprobePath = findToolBinary('ffprobe');
    const baseData = app?.getPath
      ? app.getPath('userData')
      : path.join(os.tmpdir(), 'VDJVideoNLE');
    this.cacheDir = path.join(baseData, 'stems-cache');
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  public getAllEntries(): Record<string, StemBundleEntry> {
    const out: Record<string, StemBundleEntry> = {};
    for (const [k, v] of this.entries.entries()) {
      out[k] = { ...v };
    }
    return out;
  }

  private emit(): void {
    this.onChange(this.getAllEntries());
  }

  private getOutputPaths(stemsFilePath: string): {
    acapellaPath: string;
    instrumentalPath: string;
    bothExist: boolean;
  } | null {
    try {
      const st = fs.statSync(stemsFilePath);
      const key = `${path.normalize(stemsFilePath).toLowerCase()}|${st.size}|${Math.floor(st.mtimeMs)}|v1`;
      const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 20);
      const acapellaPath = path.join(this.cacheDir, `stems_${hash}_acapella.m4a`);
      const instrumentalPath = path.join(this.cacheDir, `stems_${hash}_instrumental.m4a`);
      const bothExist =
        fs.existsSync(acapellaPath) &&
        fs.statSync(acapellaPath).size > 2048 &&
        fs.existsSync(instrumentalPath) &&
        fs.statSync(instrumentalPath).size > 2048;
      return { acapellaPath, instrumentalPath, bothExist };
    } catch {
      return null;
    }
  }

  public async prepareStemsForSource(
    sourcePath: string,
    explicitStemsPath?: string
  ): Promise<StemBundleEntry> {
    if (!sourcePath) {
      return {
        sourcePath: '',
        stemsFilePath: null,
        status: 'none',
        availableTracks: [],
        acapellaPath: null,
        instrumentalPath: null,
      };
    }

    const stemsFile = explicitStemsPath ?? findVdjStemsFile(sourcePath);
    if (!stemsFile) {
      const noneEntry: StemBundleEntry = {
        sourcePath,
        stemsFilePath: null,
        status: 'none',
        availableTracks: [],
        acapellaPath: null,
        instrumentalPath: null,
      };
      this.entries.set(sourcePath, noneEntry);
      this.emit();
      return noneEntry;
    }

    const existing = this.entries.get(sourcePath);
    if (
      existing &&
      existing.status === 'ready' &&
      existing.stemsFilePath === stemsFile &&
      existing.acapellaPath &&
      existing.instrumentalPath &&
      fs.existsSync(existing.acapellaPath) &&
      fs.existsSync(existing.instrumentalPath)
    ) {
      return existing;
    }

    const running = this.inflight.get(sourcePath);
    if (running && !explicitStemsPath) {
      return running;
    }

    const job = (async (): Promise<StemBundleEntry> => {
      const outPaths = this.getOutputPaths(stemsFile);
      if (!outPaths) {
        const errEntry: StemBundleEntry = {
          sourcePath,
          stemsFilePath: stemsFile,
          status: 'error',
          availableTracks: [],
          acapellaPath: null,
          instrumentalPath: null,
          error: 'Could not read .vdjstems file',
        };
        this.entries.set(sourcePath, errEntry);
        this.emit();
        return errEntry;
      }

      const streams = this.ffprobePath
        ? probeVdjStemsStreams(this.ffprobePath, stemsFile)
        : [
            { audioIndex: 0, title: 'vocal' },
            { audioIndex: 1, title: 'hihat' },
            { audioIndex: 2, title: 'bass' },
            { audioIndex: 3, title: 'instruments' },
            { audioIndex: 4, title: 'kick' },
          ];
      const trackNames = streams.map((s) => s.title);

      if (outPaths.bothExist) {
        const readyEntry: StemBundleEntry = {
          sourcePath,
          stemsFilePath: stemsFile,
          status: 'ready',
          availableTracks: trackNames,
          acapellaPath: outPaths.acapellaPath,
          instrumentalPath: outPaths.instrumentalPath,
        };
        this.entries.set(sourcePath, readyEntry);
        this.emit();
        return readyEntry;
      }

      if (!this.ffmpegPath) {
        const errEntry: StemBundleEntry = {
          sourcePath,
          stemsFilePath: stemsFile,
          status: 'error',
          availableTracks: trackNames,
          acapellaPath: null,
          instrumentalPath: null,
          error: 'FFmpeg is required to extract VirtualDJ .vdjstems',
        };
        this.entries.set(sourcePath, errEntry);
        this.emit();
        return errEntry;
      }

      const extractingEntry: StemBundleEntry = {
        sourcePath,
        stemsFilePath: stemsFile,
        status: 'extracting',
        availableTracks: trackNames,
        acapellaPath: null,
        instrumentalPath: null,
      };
      this.entries.set(sourcePath, extractingEntry);
      this.emit();

      // Identify vocal stream vs all instrumental streams dynamically
      const vocalStream =
        streams.find((s) => s.title.includes('vocal') || s.title.includes('vox')) ??
        streams[0];
      const instStreams = streams.filter((s) => s.audioIndex !== vocalStream.audioIndex);

      const tmpAca = `${outPaths.acapellaPath}.tmp.m4a`;
      const tmpInst = `${outPaths.instrumentalPath}.tmp.m4a`;

      try {
        // 1. Acapella: instant lossless stream copy of vocal track (~100ms!)
        await runFfmpeg(this.ffmpegPath, [
          '-y',
          '-hide_banner',
          '-i',
          stemsFile,
          '-map',
          `0:a:${vocalStream.audioIndex}`,
          '-c:a',
          'copy',
          '-movflags',
          '+faststart',
          tmpAca,
        ]);

        // 2. Instrumental: sum all non-vocal stems without loudness attenuation (normalize=0)
        if (instStreams.length === 1) {
          await runFfmpeg(this.ffmpegPath, [
            '-y',
            '-hide_banner',
            '-i',
            stemsFile,
            '-map',
            `0:a:${instStreams[0].audioIndex}`,
            '-c:a',
            'copy',
            '-movflags',
            '+faststart',
            tmpInst,
          ]);
        } else {
          const inputsStr = instStreams.map((s) => `[0:a:${s.audioIndex}]`).join('');
          const filter = `${inputsStr}amix=inputs=${instStreams.length}:duration=longest:dropout_transition=0:normalize=0[inst]`;
          await runFfmpeg(this.ffmpegPath, [
            '-y',
            '-hide_banner',
            '-i',
            stemsFile,
            '-filter_complex',
            filter,
            '-map',
            '[inst]',
            '-c:a',
            'aac',
            '-b:a',
            '192k',
            '-movflags',
            '+faststart',
            tmpInst,
          ]);
        }

        fs.renameSync(tmpAca, outPaths.acapellaPath);
        fs.renameSync(tmpInst, outPaths.instrumentalPath);

        const readyEntry: StemBundleEntry = {
          sourcePath,
          stemsFilePath: stemsFile,
          status: 'ready',
          availableTracks: trackNames,
          acapellaPath: outPaths.acapellaPath,
          instrumentalPath: outPaths.instrumentalPath,
        };
        this.entries.set(sourcePath, readyEntry);
        this.emit();
        return readyEntry;
      } catch (err) {
        for (const tmp of [tmpAca, tmpInst]) {
          try {
            if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
          } catch {
            // ignore
          }
        }
        const errEntry: StemBundleEntry = {
          sourcePath,
          stemsFilePath: stemsFile,
          status: 'error',
          availableTracks: trackNames,
          acapellaPath: null,
          instrumentalPath: null,
          error: err instanceof Error ? err.message : 'Failed to extract stems',
        };
        this.entries.set(sourcePath, errEntry);
        this.emit();
        return errEntry;
      } finally {
        this.inflight.delete(sourcePath);
      }
    })();

    this.inflight.set(sourcePath, job);
    return job;
  }
}
