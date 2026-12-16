import fs from 'fs';
import path from 'path';
import { discoverVdjDatabasePaths, lookupVdjTrackMeta } from './vdjDatabase';

export interface VdjRawLyricsResult {
  source: 'vdj-extra-db' | 'lrc-file';
  rawText: string;
  audioSig?: string;
  dbPath?: string;
}

interface SqlitePreparedStmt {
  get: (...params: unknown[]) => { xml?: string } | undefined;
}

interface SqliteDatabaseLike {
  prepare: (sql: string) => SqlitePreparedStmt;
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
 * Looks up synced lyrics for a track strictly read-only:
 * 1. Resolves VirtualDJ `AudioSig` (passed directly or looked up from VirtualDJ `database.xml`)
 * 2. Searches all VirtualDJ `extra.db` `lyrics` tables using the decoded 18-byte `lid` BLOB
 * 3. Falls back to checking a sidecar `.lrc` file right next to the media file
 */
export function lookupVdjLyrics(args: {
  filePath?: string;
  audioSig?: string;
}): VdjRawLyricsResult | null {
  const filePath = args.filePath?.trim() ?? '';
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

  if (audioSig) {
    const lid = decodeVdjAudioSigToLid(audioSig);
    if (lid) {
      const drivePrefix = /^[A-Za-z]:\\/.test(filePath) ? filePath.slice(0, 3) : undefined;
      const extraDbs = discoverVdjExtraDbPaths(drivePrefix);
      for (const extraPath of extraDbs) {
        const xml = queryLyricsFromExtraDb(extraPath, lid);
        if (xml) {
          return {
            source: 'vdj-extra-db',
            rawText: xml,
            audioSig,
            dbPath: extraPath,
          };
        }
      }
    }
  }

  // Fallback: check for a sidecar `.lrc` file next to the source audio/video track
  if (filePath) {
    const lrcPath = filePath.replace(/\.[^.]+$/, '.lrc');
    try {
      if (lrcPath !== filePath && fs.existsSync(lrcPath)) {
        const rawText = fs.readFileSync(lrcPath, 'utf8');
        if (rawText.trim().length > 0) {
          return {
            source: 'lrc-file',
            rawText,
            dbPath: lrcPath,
          };
        }
      }
    } catch {
      // ignore read errors
    }
  }

  return null;
}
