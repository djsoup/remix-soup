import { app } from 'electron';
import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  clearKaraokeFlagInVdjDatabases,
  discoverVdjDatabasePaths,
  lookupVdjTrackMeta,
} from './vdjDatabase';

export interface VdjRawLyricsResult {
  source: 'vdj-extra-db' | 'lrc-file' | 'edited';
  rawText: string;
  audioSig?: string;
  dbPath?: string;
  pendingSync?: boolean;
}

export interface SyncLyricsToVdjResult {
  ok: boolean;
  reason?: 'vdj-running' | 'no-audiosig' | 'no-db' | 'db-busy' | 'empty' | 'error';
  message: string;
  extraDbPath?: string;
  backupPath?: string;
  audioSig?: string;
  wordCount?: number;
  removedSidecarLrcCount?: number;
}

interface SqlitePreparedStmt {
  get: (...params: unknown[]) => { xml?: string } | undefined;
  run: (...params: unknown[]) => unknown;
}

interface SqliteDatabaseLike {
  prepare: (sql: string) => SqlitePreparedStmt;
  exec: (sql: string) => void;
  close: () => void;
}

type DatabaseSyncCtor = new (
  location: string,
  options?: { readOnly?: boolean; readBigInts?: boolean }
) => SqliteDatabaseLike;

function loadNodeSqliteCtor(): DatabaseSyncCtor | null {
  try {
    // Node 22+ built-in sqlite module (available in Electron 36 / Node 22.16)
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('node:sqlite') as { DatabaseSync?: DatabaseSyncCtor };
    return mod.DatabaseSync ?? null;
  } catch {
    return null;
  }
}

/**
 * Discovers all existing VirtualDJ `extra.db` SQLite databases (one per VirtualDJ database folder).
 */
export function discoverVdjExtraDbPaths(preferDrive?: string): string[] {
  const dbPaths = discoverVdjDatabasePaths();
  const candidates = new Set<string>();
  for (const dbXmlPath of dbPaths) {
    const extraPath = path.join(path.dirname(dbXmlPath), 'extra.db');
    try {
      if (fs.existsSync(extraPath)) {
        candidates.add(extraPath);
      }
    } catch {
      // ignore inaccessible path
    }
  }

  const list = Array.from(candidates);
  if (preferDrive) {
    const driveLower = preferDrive.toLowerCase();
    list.sort((a, b) => {
      const aMatch = a.toLowerCase().startsWith(driveLower) ? 0 : 1;
      const bMatch = b.toLowerCase().startsWith(driveLower) ? 0 : 1;
      return aMatch - bMatch;
    });
  }
  return list;
}

/**
 * Decodes VirtualDJ's 24-character URL-safe Base64 `AudioSig` into the 18-byte `lid` BLOB key
 * stored in VirtualDJ's `extra.db` `lyrics` table.
 */
export function decodeVdjAudioSigToLid(audioSig: string): Buffer | null {
  const trimmed = audioSig.trim();
  if (!trimmed || trimmed.length < 16) return null;
  try {
    const standardB64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const buf = Buffer.from(standardB64, 'base64');
    return buf.length >= 12 ? buf : null;
  } catch {
    return null;
  }
}

/**
 * Queries a single VirtualDJ `extra.db` in strict read-only immutable mode so it NEVER locks
 * or interferes with a running VirtualDJ instance.
 */
function queryLyricsFromExtraDb(extraDbPath: string, lid: Buffer): string | null {
  const DatabaseSync = loadNodeSqliteCtor();
  if (!DatabaseSync) return null;

  let db: SqliteDatabaseLike | null = null;
  try {
    const uriPath = extraDbPath.replace(/\\/g, '/');
    const uri = `file:///${encodeURI(uriPath)}?mode=ro&immutable=1`;
    db = new DatabaseSync(uri, { readOnly: true, readBigInts: true });
    const stmt = db.prepare('SELECT xml FROM lyrics WHERE lid = ? LIMIT 1');
    const row = stmt.get(lid);
    if (row && typeof row.xml === 'string' && row.xml.trim().length > 0) {
      return row.xml;
    }
    return null;
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

/**
 * Private AppData draft path for unsynced Remix Soup lyric edits (stored OUTSIDE the track folder
 * so VirtualDJ NEVER sees a sidecar `.lrc` file that would turn a Video `.vdjedit` into a Karaoke file!).
 */
function getLyricDraftFilePath(keySeed: string): string {
  const dir = path.join(app.getPath('userData'), 'lyric-drafts');
  fs.mkdirSync(dir, { recursive: true });
  const hash = crypto.createHash('sha1').update(keySeed.toLowerCase()).digest('hex').slice(0, 20);
  return path.join(dir, `${hash}.vdjlyrics.txt`);
}

function resolveDraftKey(args: { audioSig?: string; filePath?: string; editFilePath?: string }): string | null {
  if (args.audioSig?.trim()) return `sig:${args.audioSig.trim()}`;
  if (args.editFilePath?.trim()) return `edit:${path.normalize(args.editFilePath.trim())}`;
  if (args.filePath?.trim()) return `src:${path.normalize(args.filePath.trim())}`;
  return null;
}

export function savePendingLyricDraft(args: {
  audioSig?: string;
  filePath?: string;
  editFilePath?: string;
  vdjWordsText: string;
}): string | null {
  const key = resolveDraftKey(args);
  if (!key || !args.vdjWordsText.trim()) return null;
  const draftPath = getLyricDraftFilePath(key);
  fs.writeFileSync(draftPath, args.vdjWordsText, 'utf8');
  return draftPath;
}

function clearPendingLyricDrafts(args: {
  audioSig?: string;
  filePath?: string;
  editFilePath?: string;
}): void {
  const keys = [
    args.audioSig?.trim() ? `sig:${args.audioSig.trim()}` : null,
    args.editFilePath?.trim() ? `edit:${path.normalize(args.editFilePath.trim())}` : null,
    args.filePath?.trim() ? `src:${path.normalize(args.filePath.trim())}` : null,
  ].filter((k): k is string => Boolean(k));
  for (const k of keys) {
    try {
      const p = getLyricDraftFilePath(k);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore cleanup errors
    }
  }
}

/**
 * Removes any stale `.lrc` file created by Remix Soup (`[by:Remix Soup]`) next to the `.vdjedit`
 * or base source file so VirtualDJ keeps the track classified as a VIDEO file rather than KARAOKE!
 */
function removeRemixSoupSidecarLrcFiles(pathsToCheck: Array<string | undefined>): number {
  let removed = 0;
  const seen = new Set<string>();
  for (const raw of pathsToCheck) {
    const clean = raw?.trim();
    if (!clean) continue;
    const lrcPath = clean.replace(/\.[^.]+$/, '.lrc');
    if (lrcPath === clean) continue;
    const key = lrcPath.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (!fs.existsSync(lrcPath)) continue;
      const head = fs.readFileSync(lrcPath, 'utf8').slice(0, 300);
      if (/\[by:Remix Soup\]/i.test(head)) {
        fs.unlinkSync(lrcPath);
        removed++;
      }
    } catch {
      // ignore unlink failure
    }
  }
  return removed;
}

/**
 * Looks up synced lyrics for a track strictly read-only:
 * 1. Checks Remix Soup's private AppData lyric draft (preserves unsynced edits saved while VDJ was open
 *    WITHOUT dropping a `.lrc` in the media folder that would turn the video into a Karaoke file!)
 * 2. Checks VirtualDJ `extra.db` via the track's 18-byte `AudioSig` (`lid`) BLOB
 * 3. Falls back to an existing `.lrc` file if present and newer than `extra.db`
 */
export function lookupVdjLyrics(args: {
  filePath?: string;
  audioSig?: string;
  editFilePath?: string;
}): VdjRawLyricsResult | null {
  const filePath = args.filePath?.trim() ?? '';
  const editFilePath = args.editFilePath?.trim() ?? '';
  let audioSig = args.audioSig?.trim() ?? '';

  if (!audioSig && filePath) {
    const meta = lookupVdjTrackMeta(filePath);
    if (meta?.audioSig) {
      audioSig = meta.audioSig;
    } else if (meta?.rawSongXml) {
      const m = /\bAudioSig="([^"]+)"/i.exec(meta.rawSongXml);
      if (m && m[1]) audioSig = m[1];
    }
  }

  // 1. Check Remix Soup's private AppData pending draft first (word-accurate, zero Karaoke conflict)
  let draftCandidate: { rawText: string; path: string; mtimeMs: number } | null = null;
  const draftKeys = [
    audioSig ? `sig:${audioSig}` : null,
    editFilePath ? `edit:${path.normalize(editFilePath)}` : null,
    filePath ? `src:${path.normalize(filePath)}` : null,
  ].filter((k): k is string => Boolean(k));

  for (const k of draftKeys) {
    try {
      const dp = getLyricDraftFilePath(k);
      if (fs.existsSync(dp)) {
        const stat = fs.statSync(dp);
        const rawText = fs.readFileSync(dp, 'utf8');
        if (rawText.trim().length > 0) {
          draftCandidate = { rawText, path: dp, mtimeMs: stat.mtimeMs };
          break;
        }
      }
    } catch {
      // ignore draft read errors
    }
  }

  // 2. Check VirtualDJ `extra.db` read-only using track's AudioSig
  let extraDbCandidate: { rawText: string; path: string; mtimeMs: number } | null = null;
  if (audioSig) {
    const lid = decodeVdjAudioSigToLid(audioSig);
    if (lid) {
      const drivePrefix = /^[A-Za-z]:\\/.test(filePath) ? filePath.slice(0, 3) : undefined;
      const extraDbs = discoverVdjExtraDbPaths(drivePrefix);
      for (const extraPath of extraDbs) {
        const xml = queryLyricsFromExtraDb(extraPath, lid);
        if (xml) {
          let mtimeMs = 0;
          try {
            mtimeMs = fs.statSync(extraPath).mtimeMs;
          } catch {
            mtimeMs = 0;
          }
          extraDbCandidate = { rawText: xml, path: extraPath, mtimeMs };
          break;
        }
      }
    }
  }

  // 3. Check for any legacy sidecar `.lrc` file (only if newer than extra.db or no extra.db row)
  let lrcCandidate: { rawText: string; path: string; mtimeMs: number } | null = null;
  const lrcPathsToCheck: string[] = [];
  if (editFilePath) {
    const p = editFilePath.replace(/\.[^.]+$/, '.lrc');
    if (p !== editFilePath) lrcPathsToCheck.push(p);
  }
  if (filePath) {
    const p = filePath.replace(/\.[^.]+$/, '.lrc');
    if (p !== filePath && !lrcPathsToCheck.some((x) => x.toLowerCase() === p.toLowerCase())) {
      lrcPathsToCheck.push(p);
    }
  }
  for (const candidatePath of lrcPathsToCheck) {
    try {
      if (fs.existsSync(candidatePath)) {
        const stat = fs.statSync(candidatePath);
        const rawText = fs.readFileSync(candidatePath, 'utf8');
        if (rawText.trim().length > 0) {
          lrcCandidate = { rawText, path: candidatePath, mtimeMs: stat.mtimeMs };
          break;
        }
      }
    } catch {
      // ignore read errors
    }
  }

  // Priority: AppData pending draft (if newer than extra.db) > extra.db (unless .lrc is strictly newer) > .lrc
  if (draftCandidate && (!extraDbCandidate || draftCandidate.mtimeMs > extraDbCandidate.mtimeMs + 1000)) {
    return {
      source: 'edited',
      rawText: draftCandidate.rawText,
      audioSig: audioSig || undefined,
      dbPath: extraDbCandidate?.path ?? draftCandidate.path,
      pendingSync: true,
    };
  }

  if (lrcCandidate && (!extraDbCandidate || lrcCandidate.mtimeMs > extraDbCandidate.mtimeMs + 1500)) {
    return {
      source: 'lrc-file',
      rawText: lrcCandidate.rawText,
      audioSig: audioSig || undefined,
      dbPath: lrcCandidate.path,
      pendingSync: /\[by:Remix Soup\]/i.test(lrcCandidate.rawText),
    };
  }

  if (extraDbCandidate) {
    return {
      source: 'vdj-extra-db',
      rawText: extraDbCandidate.rawText,
      audioSig,
      dbPath: extraDbCandidate.path,
    };
  }

  return null;
}

/**
 * Checks whether VirtualDJ is currently running on Windows so we never contend for a SQLite write lock.
 */
export function isVirtualDjRunning(): boolean {
  if (process.platform !== 'win32') return false;
  try {
    const out = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      timeout: 2500,
      windowsHide: true,
    });
    return /^"(?:virtualdj|virtualdj8|virtualdj_pro|virtualdj_home)\.exe"/im.test(out);
  } catch {
    return false;
  }
}

/**
 * Creates a timestamped safety backup of `extra.db` in Remix Soup's AppData folder before writing,
 * pruning old backups beyond the most recent 10 per drive.
 */
function createExtraDbBackup(extraDbPath: string): string {
  const backupDir = path.join(app.getPath('userData'), 'extra-db-backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const driveTag = /^[A-Za-z]:/.test(extraDbPath)
    ? extraDbPath[0].toUpperCase()
    : 'LOCAL';
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  const prefix = `${driveTag}_extra_`;
  const backupPath = path.join(backupDir, `${prefix}${stamp}.db.bak`);
  fs.copyFileSync(extraDbPath, backupPath);

  // Keep only the 10 most recent backups for this drive
  try {
    const existing = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith(prefix) && f.endsWith('.db.bak'))
      .sort()
      .reverse();
    for (const oldFile of existing.slice(10)) {
      try {
        fs.unlinkSync(path.join(backupDir, oldFile));
      } catch {
        // ignore prune error
      }
    }
  } catch {
    // ignore readdir error
  }

  return backupPath;
}

/**
 * Safely writes edited word-by-word lyrics (`[start-end] word`) into VirtualDJ's `extra.db`
 * `lyrics` table for the track's `AudioSig`:
 * 1. Verifies VirtualDJ is NOT currently running (prevents lock/corruption).
 * 2. Verifies no active SQLite WAL/journal file is left open.
 * 3. Creates a timestamped backup of `extra.db` in AppData before any write.
 * 4. Runs a single atomic SQLite `BEGIN IMMEDIATE` ... `INSERT OR REPLACE` ... `COMMIT`.
 */
export function syncLyricsToVdjExtraDb(args: {
  filePath?: string;
  editFilePath?: string;
  audioSig?: string;
  existingDbPath?: string;
  vdjWordsText: string;
}): SyncLyricsToVdjResult {
  const vdjWordsText = (args.vdjWordsText ?? '').trim();
  if (!vdjWordsText) {
    return {
      ok: false,
      reason: 'empty',
      message: 'No lyric words to sync to VirtualDJ.',
    };
  }

  const filePath = args.filePath?.trim() ?? '';
  const editFilePath = args.editFilePath?.trim() ?? '';
  let audioSig = args.audioSig?.trim() ?? '';
  if (!audioSig && filePath) {
    const meta = lookupVdjTrackMeta(filePath);
    if (meta?.audioSig) {
      audioSig = meta.audioSig;
    } else if (meta?.rawSongXml) {
      const m = /\bAudioSig="([^"]+)"/i.exec(meta.rawSongXml);
      if (m && m[1]) audioSig = m[1];
    }
  }

  if (isVirtualDjRunning()) {
    // Save private AppData draft (NOT a sidecar .lrc in the media folder, which triggers Karaoke mode!)
    savePendingLyricDraft({ audioSig, filePath, editFilePath, vdjWordsText });
    return {
      ok: false,
      reason: 'vdj-running',
      message:
        'Saved draft in Remix Soup — close VirtualDJ first so extra.db is not locked, then click Sync to VDJ.',
    };
  }

  const DatabaseSync = loadNodeSqliteCtor();
  if (!DatabaseSync) {
    return {
      ok: false,
      reason: 'error',
      message: 'SQLite engine is unavailable in this Electron runtime.',
    };
  }

  const lid = audioSig ? decodeVdjAudioSigToLid(audioSig) : null;
  if (!audioSig || !lid) {
    savePendingLyricDraft({ filePath, editFilePath, vdjWordsText });
    return {
      ok: false,
      reason: 'no-audiosig',
      message:
        'This track has no VirtualDJ AudioSig fingerprint yet. Analyze it in VirtualDJ once, then sync lyrics.',
    };
  }

  const drivePrefix = /^[A-Za-z]:\\/.test(filePath) ? filePath.slice(0, 3) : undefined;
  const extraDbs = discoverVdjExtraDbPaths(drivePrefix);
  let targetDbPath: string | null = null;

  // Prefer the exact extra.db that already holds this track's lyrics row
  if (
    args.existingDbPath &&
    /extra\.db$/i.test(args.existingDbPath) &&
    fs.existsSync(args.existingDbPath)
  ) {
    targetDbPath = args.existingDbPath;
  }
  if (!targetDbPath) {
    for (const candidate of extraDbs) {
      if (queryLyricsFromExtraDb(candidate, lid)) {
        targetDbPath = candidate;
        break;
      }
    }
  }
  if (!targetDbPath && extraDbs.length > 0) {
    targetDbPath = extraDbs[0];
  }

  if (!targetDbPath || !fs.existsSync(targetDbPath)) {
    savePendingLyricDraft({ audioSig, filePath, editFilePath, vdjWordsText });
    return {
      ok: false,
      reason: 'no-db',
      message: 'Could not locate a VirtualDJ extra.db database on your drives.',
    };
  }

  // Safety check: refuse if a non-empty SQLite journal or WAL indicates an active/unflushed writer
  for (const suffix of ['-journal', '-wal']) {
    const sideFile = `${targetDbPath}${suffix}`;
    try {
      if (fs.existsSync(sideFile) && fs.statSync(sideFile).size > 0) {
        savePendingLyricDraft({ audioSig, filePath, editFilePath, vdjWordsText });
        return {
          ok: false,
          reason: 'db-busy',
          message: `VirtualDJ extra.db has an active ${suffix} file. Open & close VirtualDJ cleanly before syncing.`,
        };
      }
    } catch {
      // ignore stat check failure
    }
  }

  let backupPath: string;
  try {
    backupPath = createExtraDbBackup(targetDbPath);
  } catch (err) {
    return {
      ok: false,
      reason: 'error',
      message: `Could not create extra.db safety backup: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const payloadWithHeader = vdjWordsText.startsWith('#CUSTOM')
    ? `${vdjWordsText}\n`
    : `#CUSTOM\n${vdjWordsText}\n`;

  let db: SqliteDatabaseLike | null = null;
  try {
    db = new DatabaseSync(targetDbPath, { readOnly: false });
    db.exec('PRAGMA busy_timeout = 3000;');
    db.exec('BEGIN IMMEDIATE;');
    const stmt = db.prepare('INSERT OR REPLACE INTO lyrics (lid, xml) VALUES (?, ?)');
    stmt.run(lid, payloadWithHeader);
    db.exec('COMMIT;');

    // Clean up pending draft, remove any stale `[by:Remix Soup]` sidecar `.lrc` files,
    // and clear any stale Karaoke flag (0x20) in VirtualDJ database.xml (since VDJ is verified closed!)
    clearPendingLyricDrafts({ audioSig, filePath, editFilePath });
    const removedSidecarLrcCount = removeRemixSoupSidecarLrcFiles([editFilePath, filePath]);
    clearKaraokeFlagInVdjDatabases([editFilePath, filePath]);

    const wordCount = vdjWordsText
      .split('\n')
      .filter((l) => l.trim().startsWith('[')).length;
    return {
      ok: true,
      message: `Synced ${wordCount} lyric words to VirtualDJ extra.db`,
      extraDbPath: targetDbPath,
      backupPath,
      audioSig,
      wordCount,
      removedSidecarLrcCount,
    };
  } catch (err) {
    try {
      db?.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    return {
      ok: false,
      reason: 'error',
      message: `Failed to write extra.db (backup preserved): ${err instanceof Error ? err.message : String(err)}`,
      backupPath,
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close error
    }
  }
}
