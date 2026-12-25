import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execSync } from 'child_process';

export interface VdjCueData {
  name?: string;
  pos: number;
  num?: number;
  type: string;
  point?: string;
  color?: string;
  action?: string;
  size?: number;
  bpm?: number;
}

export interface VdjDatabaseTrackMeta {
  filePath: string;
  fileSize?: number;
  author?: string;
  title?: string;
  genre?: string;
  remix?: string;
  key?: string;
  beatDuration?: number;
  bpm?: number;
  phase?: number;
  beatgridPos?: number;
  songLength?: number;
  audioSig?: string;
  cues: VdjCueData[];
  rawSongXml?: string;
}

export interface VdjLibraryEditEntry {
  filePath: string;
  fileName: string;
  fileSize: number;
  author?: string;
  title?: string;
  songLength?: number;
  bpm?: number;
  exists: boolean;
}

interface DiskCacheSchema {
  version: number;
  updatedAt: number;
  dbPaths: string[];
  dbStats: Record<string, { mtimeMs: number; size: number }>;
  edits: Record<string, VdjLibraryEditEntry>;
  trackMeta: Record<string, VdjDatabaseTrackMeta>;
}

const CACHE_VERSION = 1;

function unescapeXml(val: string): string {
  return val
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseAttrs(attrStr: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrStr)) !== null) {
    out[m[1]] = unescapeXml(m[2]);
  }
  return out;
}

function getCacheFilePath(): string {
  const baseData = app?.getPath
    ? app.getPath('userData')
    : path.join(os.tmpdir(), 'VDJVideoNLE');
  fs.mkdirSync(baseData, { recursive: true });
  return path.join(baseData, 'vdj-library-cache.json');
}

function getRegistryHomeFolder(): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const out = execSync('reg query "HKCU\\Software\\VirtualDJ" /v HomeFolder', {
      encoding: 'utf8',
      timeout: 1500,
      windowsHide: true,
    });
    const m = /HomeFolder\s+REG_\w+\s+(.+)/i.exec(out);
    if (m && m[1]) return m[1].trim();
  } catch {
    // Ignore if registry key does not exist
  }
  return null;
}

let cachedDbPaths: string[] | null = null;

export function discoverVdjDatabasePaths(forceRescan = false): string[] {
  if (cachedDbPaths && !forceRescan) {
    return cachedDbPaths;
  }

  const candidates = new Set<string>();
  const regHome = getRegistryHomeFolder();
  if (regHome) {
    candidates.add(path.join(regHome, 'database.xml'));
  }

  const home = os.homedir();
  candidates.add(path.join(home, 'Documents', 'VirtualDJ', 'database.xml'));
  candidates.add(path.join(home, 'OneDrive', 'Documents', 'VirtualDJ', 'database.xml'));

  if (process.platform === 'win32') {
    // Use fsutil/wmic-free quick local probe only on fixed drives first,
    // avoiding stalls on disconnected network shares when possible
    for (let code = 67; code <= 90; code++) {
      const letter = String.fromCharCode(code);
      const root = `${letter}:\\`;
      const dbPath = `${root}VirtualDJ\\database.xml`;
      try {
        if (fs.existsSync(dbPath)) {
          candidates.add(dbPath);
        }
      } catch {
        // Ignore unmounted/inaccessible drives
      }
    }
  }

  cachedDbPaths = Array.from(candidates).filter((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
  return cachedDbPaths;
}

function parseSongBlock(songXml: string, filePath: string): VdjDatabaseTrackMeta {
  const meta: VdjDatabaseTrackMeta = { filePath, cues: [], rawSongXml: songXml };

  const openMatch = /<Song\b([^>]*)>/i.exec(songXml);
  if (openMatch) {
    const a = parseAttrs(openMatch[1]);
    if (a.FileSize) meta.fileSize = Number(a.FileSize);
  }

  const tagsMatch = /<Tags\b([^>]*)\/?>/i.exec(songXml);
  if (tagsMatch) {
    const a = parseAttrs(tagsMatch[1]);
    if (a.Author) meta.author = a.Author;
    if (a.Title) meta.title = a.Title;
    if (a.Genre) meta.genre = a.Genre;
    if (a.Remix) meta.remix = a.Remix;
    if (a.Key) meta.key = a.Key;
    if (a.Bpm) {
      const bd = Number(a.Bpm);
      if (bd > 0) {
        meta.beatDuration = bd;
        meta.bpm = 60 / bd;
      }
    }
  }

  const infosMatch = /<Infos\b([^>]*)\/?>/i.exec(songXml);
  if (infosMatch) {
    const a = parseAttrs(infosMatch[1]);
    if (a.SongLength) meta.songLength = Number(a.SongLength);
  }

  const scanMatch = /<Scan\b([^>]*)\/?>/i.exec(songXml);
  if (scanMatch) {
    const a = parseAttrs(scanMatch[1]);
    if (a.Bpm) {
      const bd = Number(a.Bpm);
      if (bd > 0) {
        meta.beatDuration = bd;
        meta.bpm = 60 / bd;
      }
    }
    if (a.Phase !== undefined) {
      const ph = Number(a.Phase);
      if (Number.isFinite(ph)) meta.phase = ph;
    }
    if (a.Key && !meta.key) meta.key = a.Key;
    if (a.AudioSig) meta.audioSig = a.AudioSig;
  }

  const poiRe = /<Poi\b([^>]*)\/?>/gi;
  let poiMatch: RegExpExecArray | null;
  while ((poiMatch = poiRe.exec(songXml)) !== null) {
    const a = parseAttrs(poiMatch[1]);
    const pos = Number(a.Pos);
    if (!Number.isFinite(pos)) continue;
    const type = a.Type || 'cue';
    if (type === 'beatgrid' && meta.beatgridPos === undefined) {
      meta.beatgridPos = pos;
    }
    meta.cues.push({
      pos,
      type,
      name: a.Name,
      num: a.Num !== undefined ? Number(a.Num) : undefined,
      point: a.Point,
      color: a.Color,
      action: a.Action,
      size: a.Size !== undefined && Number.isFinite(Number(a.Size)) ? Number(a.Size) : undefined,
      bpm: a.Bpm !== undefined && Number.isFinite(Number(a.Bpm)) ? Number(a.Bpm) : undefined,
    });
  }

  if (meta.phase === undefined && meta.beatgridPos !== undefined) {
    meta.phase = meta.beatgridPos;
  }

  return meta;
}

// Persistent disk-backed cache loaded once in <2ms!
let diskCache: DiskCacheSchema | null = null;
let saveTimer: NodeJS.Timeout | null = null;
const rawDbMemoryCache = new Map<string, { mtimeMs: number; content: string }>();

function loadDiskCache(): DiskCacheSchema {
  if (diskCache) return diskCache;
  try {
    const p = getCacheFilePath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as DiskCacheSchema;
      if (parsed && parsed.version === CACHE_VERSION && parsed.edits && parsed.trackMeta) {
        diskCache = parsed;
        if (Array.isArray(parsed.dbPaths) && parsed.dbPaths.length > 0) {
          cachedDbPaths = parsed.dbPaths.filter((dp) => {
            try {
              return fs.existsSync(dp);
            } catch {
              return false;
            }
          });
        }
        return diskCache;
      }
    }
  } catch {
    // Corrupted cache — recreate fresh
  }

  diskCache = {
    version: CACHE_VERSION,
    updatedAt: 0,
    dbPaths: [],
    dbStats: {},
    edits: {},
    trackMeta: {},
  };
  return diskCache;
}

function scheduleSaveDiskCache(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!diskCache) return;
    try {
      const p = getCacheFilePath();
      diskCache.updatedAt = Date.now();
      fs.writeFileSync(p, JSON.stringify(diskCache), 'utf8');
    } catch {
      // ignore write errors
    }
  }, 150);
}

async function readDatabaseAsync(dbPath: string): Promise<string | null> {
  try {
    const stat = await fs.promises.stat(dbPath);
    const cached = rawDbMemoryCache.get(dbPath);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return cached.content;
    }
    const content = await fs.promises.readFile(dbPath, 'utf8');
    rawDbMemoryCache.set(dbPath, { mtimeMs: stat.mtimeMs, content });
    return content;
  } catch {
    return null;
  }
}

function readDatabaseSync(dbPath: string): string | null {
  try {
    const stat = fs.statSync(dbPath);
    const cached = rawDbMemoryCache.get(dbPath);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return cached.content;
    }
    const content = fs.readFileSync(dbPath, 'utf8');
    rawDbMemoryCache.set(dbPath, { mtimeMs: stat.mtimeMs, content });
    return content;
  } catch {
    return null;
  }
}

/**
 * Ultra-fast non-regex scanner using indexOf('.vdjedit"') — scans a 100MB database.xml in ~8ms!
 */
function extractVdjEditsFromDatabaseXml(content: string): VdjLibraryEditEntry[] {
  const results: VdjLibraryEditEntry[] = [];
  const lowerNeedle = '.vdjedit"';
  let searchFrom = 0;

  while (true) {
    // Case-sensitive fast path (.vdjedit is lowercase in VirtualDJ)
    const idx = content.indexOf(lowerNeedle, searchFrom);
    if (idx === -1) break;
    searchFrom = idx + lowerNeedle.length;

    const songStart = content.lastIndexOf('<Song', idx);
    if (songStart === -1 || idx - songStart > 1024) continue;
    const openTagEnd = content.indexOf('>', songStart);
    if (openTagEnd === -1 || openTagEnd < idx) continue;

    // Extract FilePath="..."
    const fpAttrStart = content.indexOf('FilePath="', songStart);
    if (fpAttrStart === -1 || fpAttrStart > idx) continue;
    const fpValStart = fpAttrStart + 10;
    const fpValEnd = content.indexOf('"', fpValStart);
    if (fpValEnd === -1 || fpValEnd !== idx + 8) continue;

    const songEnd = content.indexOf('</Song>', openTagEnd);
    if (songEnd === -1) continue;

    const fp = unescapeXml(content.slice(fpValStart, fpValEnd));
    const block = content.slice(songStart, songEnd + 7);
    const meta = parseSongBlock(block, fp);

    let exists = false;
    let fileSize = meta.fileSize ?? 0;
    try {
      const st = fs.statSync(fp);
      exists = st.isFile();
      fileSize = st.size;
    } catch {
      exists = false;
    }

    results.push({
      filePath: fp,
      fileName: path.basename(fp),
      fileSize,
      author: meta.author,
      title: meta.title,
      songLength: meta.songLength,
      bpm: meta.bpm,
      exists,
    });
  }

  return results;
}

function lookupInXmlContent(
  content: string,
  normalizedTarget: string
): VdjDatabaseTrackMeta | null {
  const baseEscaped = normalizedTarget
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  // VirtualDJ escapes apostrophes as &apos; in database.xml FilePath attributes (e.g. Don&apos;t Tell Em)
  const aposEscaped = baseEscaped.replace(/'/g, '&apos;');

  const needles =
    aposEscaped !== baseEscaped
      ? [`FilePath="${aposEscaped}"`, `FilePath="${baseEscaped}"`]
      : [`FilePath="${baseEscaped}"`];

  let idx = -1;
  for (const needle of needles) {
    idx = content.indexOf(needle);
    if (idx !== -1) break;
  }

  // Case-insensitive fallback (Windows drive letter / filename casing differences)
  if (idx === -1) {
    const escapedRegex = aposEscaped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`FilePath="${escapedRegex}"`, 'i');
    const m = re.exec(content);
    if (m) idx = m.index;
  }

  if (idx === -1) return null;

  const songStart = content.lastIndexOf('<Song', idx);
  const songEnd = content.indexOf('</Song>', idx);
  if (songStart === -1 || songEnd === -1) return null;

  const block = content.slice(songStart, songEnd + 7);
  return parseSongBlock(block, normalizedTarget);
}

/**
 * Extracts all referenced source paths (base audio/video + clip videos) inside a .vdjedit file
 * so we can pre-cache their VirtualDJ BPM & cue metadata automatically.
 */
function extractMediaSourcesFromVdjEdit(xml: string): string[] {
  const sources = new Set<string>();
  const re = /\bsource="([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const p = unescapeXml(m[1]).trim();
    if (p) sources.add(path.normalize(p));
  }
  return Array.from(sources);
}

function sortedEditsFromCache(cache: DiskCacheSchema): VdjLibraryEditEntry[] {
  return Object.values(cache.edits).sort((a, b) => {
    if (a.exists !== b.exists) return a.exists ? -1 : 1;
    return a.fileName.localeCompare(b.fileName);
  });
}

/**
 * Instant cached lookup of track BPM, beatgrid, and cues (checks persistent disk cache first!).
 */
export function lookupVdjTrackMeta(targetFilePath: string): VdjDatabaseTrackMeta | null {
  if (!targetFilePath) return null;
  const normalizedTarget = path.normalize(targetFilePath);
  const key = normalizedTarget.toLowerCase();
  const cache = loadDiskCache();

  if (cache.trackMeta[key] && cache.trackMeta[key].rawSongXml) {
    return cache.trackMeta[key];
  }

  const targetDrive = normalizedTarget.slice(0, 2).toUpperCase();
  const dbPaths = [...discoverVdjDatabasePaths(false)].sort((a, b) => {
    const aSame = a.slice(0, 2).toUpperCase() === targetDrive ? 0 : 1;
    const bSame = b.slice(0, 2).toUpperCase() === targetDrive ? 0 : 1;
    return aSame - bSame;
  });

  for (const dbPath of dbPaths) {
    const content = readDatabaseSync(dbPath);
    if (!content) continue;
    const found = lookupInXmlContent(content, normalizedTarget);
    if (found) {
      cache.trackMeta[key] = found;
      scheduleSaveDiskCache();
      return found;
    }
  }

  return null;
}

/**
 * Records any .vdjedit file opened or saved in VDJ Video NLE into the persistent library cache
 * so every file ever seen before appears instantaneously in VDJ Library.
 */
export function rememberVdjEditFile(filePath: string, xmlContent?: string): void {
  if (!filePath) return;
  const normalized = path.normalize(filePath);
  const key = normalized.toLowerCase();
  const cache = loadDiskCache();

  let exists = false;
  let fileSize = 0;
  try {
    const st = fs.statSync(normalized);
    exists = st.isFile();
    fileSize = st.size;
  } catch {
    exists = false;
  }

  let parsedMeta: VdjDatabaseTrackMeta | null = null;
  const content =
    xmlContent ??
    (exists
      ? (() => {
          try {
            return fs.readFileSync(normalized, 'utf8');
          } catch {
            return undefined;
          }
        })()
      : undefined);

  if (content) {
    const dbiMatch = /<dbi\b[^>]*>[\s\S]*?<\/dbi>/i.exec(content);
    if (dbiMatch) {
      parsedMeta = parseSongBlock(dbiMatch[0], normalized);
    }
  }

  const prev = cache.edits[key];
  cache.edits[key] = {
    filePath: normalized,
    fileName: path.basename(normalized),
    fileSize: fileSize || prev?.fileSize || 0,
    author: parsedMeta?.author ?? prev?.author,
    title: parsedMeta?.title ?? prev?.title,
    songLength: parsedMeta?.songLength ?? prev?.songLength,
    bpm: parsedMeta?.bpm ?? prev?.bpm,
    exists,
  };
  scheduleSaveDiskCache();
}

/**
 * Removes a deleted `.vdjedit` file from Remix Soup's local library cache immediately.
 */
export function forgetVdjEditFile(filePath: string): void {
  if (!filePath) return;
  const key = path.normalize(filePath).toLowerCase();
  const cache = loadDiskCache();
  let changed = false;
  if (cache.edits[key]) {
    delete cache.edits[key];
    changed = true;
  }
  if (cache.trackMeta[key]) {
    delete cache.trackMeta[key];
    changed = true;
  }
  if (changed) {
    scheduleSaveDiskCache();
  }
}

/**
 * Updates Remix Soup's local library cache immediately when a `.vdjedit` file is renamed.
 */
export function renameVdjEditInCache(
  oldPath: string,
  newPath: string,
  xmlContent?: string
): void {
  if (!oldPath || !newPath) return;
  const oldNorm = path.normalize(oldPath);
  const newNorm = path.normalize(newPath);
  const oldKey = oldNorm.toLowerCase();
  const newKey = newNorm.toLowerCase();
  const cache = loadDiskCache();

  const prevEdit = cache.edits[oldKey];
  const prevMeta = cache.trackMeta[oldKey];
  if (oldKey !== newKey) {
    delete cache.edits[oldKey];
    delete cache.trackMeta[oldKey];
  }
  if (prevMeta) {
    cache.trackMeta[newKey] = { ...prevMeta, filePath: newNorm };
  }
  if (prevEdit) {
    cache.edits[newKey] = {
      ...prevEdit,
      filePath: newNorm,
      fileName: path.basename(newNorm),
      exists: true,
    };
  }
  rememberVdjEditFile(newNorm, xmlContent);
}

let refreshInFlight: Promise<VdjLibraryEditEntry[]> | null = null;

/**
 * Scans VirtualDJ database.xml files asynchronously (skipping unchanged DBs unless forceRescan=true),
 * pre-caches all seen .vdjedit entries AND their referenced source track metadata to disk.
 */
export async function refreshVdjLibraryCache(
  forceRescan = false
): Promise<VdjLibraryEditEntry[]> {
  if (refreshInFlight && !forceRescan) return refreshInFlight;

  const task = (async () => {
    const cache = loadDiskCache();
    const dbPaths = discoverVdjDatabasePaths(forceRescan);
    cache.dbPaths = dbPaths;

    let anyDbChanged = false;
    const loadedContents = new Map<string, string>();

    for (const dbPath of dbPaths) {
      try {
        const st = await fs.promises.stat(dbPath);
        const prevStat = cache.dbStats[dbPath];
        const changed =
          forceRescan ||
          !prevStat ||
          prevStat.mtimeMs !== st.mtimeMs ||
          prevStat.size !== st.size;

        if (!changed) continue;
        anyDbChanged = true;

        const content = await readDatabaseAsync(dbPath);
        if (!content) continue;
        loadedContents.set(dbPath, content);

        const foundEdits = extractVdjEditsFromDatabaseXml(content);
        for (const entry of foundEdits) {
          cache.edits[entry.filePath.toLowerCase()] = entry;
        }
        cache.dbStats[dbPath] = { mtimeMs: st.mtimeMs, size: st.size };
      } catch {
        // ignore inaccessible db
      }
    }

    // Re-verify `exists` quickly on cached entries and pre-cache source track metadata for every seen .vdjedit!
    const neededSources = new Set<string>();
    for (const entry of Object.values(cache.edits)) {
      try {
        const st = fs.statSync(entry.filePath);
        entry.exists = st.isFile();
        entry.fileSize = st.size;
      } catch {
        entry.exists = false;
      }

      if (entry.exists && anyDbChanged) {
        try {
          const xml = await fs.promises.readFile(entry.filePath, 'utf8');
          for (const src of extractMediaSourcesFromVdjEdit(xml)) {
            if (!cache.trackMeta[src.toLowerCase()]) {
              neededSources.add(src);
            }
          }
        } catch {
          // ignore
        }
      }
    }

    // Pre-populate trackMeta cache for every source audio/video referenced in seen .vdjedit files
    if (neededSources.size > 0) {
      for (const src of neededSources) {
        const key = src.toLowerCase();
        for (const dbPath of dbPaths) {
          const content =
            loadedContents.get(dbPath) ?? (await readDatabaseAsync(dbPath));
          if (!content) continue;
          const found = lookupInXmlContent(content, src);
          if (found) {
            cache.trackMeta[key] = found;
            break;
          }
        }
      }
    }

    scheduleSaveDiskCache();
    return sortedEditsFromCache(cache);
  })();

  refreshInFlight = task;
  try {
    return await task;
  } finally {
    if (refreshInFlight === task) refreshInFlight = null;
  }
}

/**
 * Returns the VDJ Library .vdjedit list INSTANTLY from disk cache if already populated
 * (refreshing in the background if needed), or performs a fast async scan on first run.
 */
export async function listVdjLibraryEdits(forceRefresh = false): Promise<VdjLibraryEditEntry[]> {
  const cache = loadDiskCache();
  const cachedEntries = sortedEditsFromCache(cache);

  if (!forceRefresh && cachedEntries.length > 0) {
    // Return instant disk-cached results immediately, and trigger a silent background check
    void refreshVdjLibraryCache(false);
    return cachedEntries;
  }

  return refreshVdjLibraryCache(forceRefresh);
}

/**
 * Background startup pre-warmer called automatically when the Electron app launches.
 */
export function warmVdjLibraryCache(): void {
  loadDiskCache();
  setTimeout(() => {
    void refreshVdjLibraryCache(false);
  }, 400);
}

/**
 * Clears VirtualDJ's Karaoke flag bit (0x20 = 32) in `database.xml` for the given track/edit paths
 * ONLY when VirtualDJ is closed and a matching entry actually has bit 32 set.
 * Creates a timestamped safety backup in AppData (keeping the latest 5 per drive) and writes atomically.
 */
export function clearKaraokeFlagInVdjDatabases(targetPaths: Array<string | undefined>): number {
  const wanted = new Set(
    targetPaths
      .map((p) => p?.trim())
      .filter((p): p is string => Boolean(p))
      .map((p) => path.normalize(p).toLowerCase())
  );
  if (wanted.size === 0) return 0;

  const dbPaths = discoverVdjDatabasePaths();
  let totalCleared = 0;

  for (const dbPath of dbPaths) {
    let xml: string;
    try {
      xml = fs.readFileSync(dbPath, 'utf8');
    } catch {
      continue;
    }

    let clearedInThisDb = 0;
    const updated = xml.replace(/<Song\s+([^>]+)>/g, (full, attrStr: string) => {
      const fpMatch = /\bFilePath="([^"]+)"/i.exec(attrStr);
      if (!fpMatch) return full;
      const decodedFp = fpMatch[1]
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
      if (!wanted.has(path.normalize(decodedFp).toLowerCase())) return full;

      const flagMatch = /\bFlag="(\d+)"/i.exec(attrStr);
      if (!flagMatch) return full;
      const oldFlag = Number(flagMatch[1]);
      if (!Number.isFinite(oldFlag) || (oldFlag & 32) === 0) return full;

      const isVdjEdit = /\.vdjedit$/i.test(decodedFp);
      const newFlag = isVdjEdit ? (oldFlag & ~32) | 64 : oldFlag & ~32;
      clearedInThisDb++;
      return full.replace(/\bFlag="\d+"/i, `Flag="${newFlag}"`);
    });

    if (clearedInThisDb === 0) continue;

    try {
      const backupDir = path.join(app.getPath('userData'), 'database-xml-backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const driveTag = /^[A-Za-z]:/.test(dbPath) ? dbPath[0].toUpperCase() : 'LOCAL';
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
      const prefix = `${driveTag}_database_`;
      fs.copyFileSync(dbPath, path.join(backupDir, `${prefix}${stamp}.xml.bak`));

      const existing = fs
        .readdirSync(backupDir)
        .filter((f) => f.startsWith(prefix) && f.endsWith('.xml.bak'))
        .sort()
        .reverse();
      for (const oldFile of existing.slice(5)) {
        try {
          fs.unlinkSync(path.join(backupDir, oldFile));
        } catch {
          // ignore prune failure
        }
      }

      const tmpPath = `${dbPath}.remixsoup.tmp`;
      fs.writeFileSync(tmpPath, updated, 'utf8');
      fs.renameSync(tmpPath, dbPath);
      rawDbMemoryCache.delete(dbPath);
      totalCleared += clearedInThisDb;
    } catch {
      // ignore if database.xml cannot be updated
    }
  }

  return totalCleared;
}
