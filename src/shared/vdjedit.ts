import type {
  AudioEditClip,
  AudioEditKind,
  AutomixPoiMarker,
  SongMapMarker,
  VdjCuePoint,
  VdjEditDocument,
  VdjTrackMeta,
  VideoEditClip,
  VideoFxActionClip,
} from './types';
import { computeEditedDuration, flattenVideoLayers } from './timelineMath';
import {
  buildVdjFxActionStrings,
  getVideoFxPreset,
  matchPresetFromVdjName,
  parseVdjFxActionString,
} from './videoFx';
import {
  displayColorForSongMap,
  getSongMapPreset,
  inferSongMapKind,
  parseVdjScanSongMap,
  serializeVdjScanSongMap,
} from './songMaps';
import { extractAutomixPoisFromCues } from './automix';

let idCounter = 1;
export function createClipId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
}

export function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function unescapeXmlAttr(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Formats a floating point number in VirtualDJ's .vdjedit convention:
 * up to 6 decimal places, keeping ".0" for whole numbers (e.g., 0 -> "0.0").
 */
export function formatVdjNumber(value: number): string {
  if (!Number.isFinite(value)) return '0.0';
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  const fixed = rounded.toFixed(6).replace(/0+$/, '');
  return fixed.endsWith('.') ? `${fixed}0` : fixed;
}

export function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attrString)) !== null) {
    attrs[match[1]] = unescapeXmlAttr(match[2]);
  }
  return attrs;
}

function extractSection(xml: string, tagName: string): string | null {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = re.exec(xml);
  return match ? match[1] : null;
}

function extractFullTag(xml: string, tagName: string): string | null {
  const re = new RegExp(`<${tagName}\\b[^>]*>[\\s\\S]*?<\\/${tagName}>`, 'i');
  const match = re.exec(xml);
  return match ? match[0] : null;
}

export function parseDbiMetadata(dbiXml: string): VdjTrackMeta {
  const meta: VdjTrackMeta = { cues: [] };

  const dbiOpen = /<dbi\b([^>]*)>/i.exec(dbiXml);
  if (dbiOpen) {
    const attrs = parseAttributes(dbiOpen[1]);
    if (attrs.FilePath) meta.filePath = attrs.FilePath;
    if (attrs.FileSize) meta.fileSize = Number(attrs.FileSize);
  }

  const tagsMatch = /<Tags\b([^>]*)\/?>/i.exec(dbiXml);
  if (tagsMatch) {
    const a = parseAttributes(tagsMatch[1]);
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

  const infosMatch = /<Infos\b([^>]*)\/?>/i.exec(dbiXml);
  if (infosMatch) {
    const a = parseAttributes(infosMatch[1]);
    if (a.SongLength) meta.songLength = Number(a.SongLength);
  }

  const scanMatch = /<Scan\b([^>]*)\/?>/i.exec(dbiXml);
  if (scanMatch) {
    const a = parseAttributes(scanMatch[1]);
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
    if (a.SongMap) meta.songMap = a.SongMap;
  }

  const poiRe = /<Poi\b([^>]*)\/?>/gi;
  let poiMatch: RegExpExecArray | null;
  while ((poiMatch = poiRe.exec(dbiXml)) !== null) {
    const a = parseAttributes(poiMatch[1]);
    const pos = Number(a.Pos);
    if (!Number.isFinite(pos)) continue;
    const type = a.Type || 'cue';
    if (type === 'beatgrid' && meta.beatgridPos === undefined) {
      meta.beatgridPos = pos;
    }
    const cue: VdjCuePoint = {
      pos,
      type,
      name: a.Name,
      num: a.Num !== undefined ? Number(a.Num) : undefined,
      point: a.Point,
      color: a.Color,
      action: a.Action,
      size: a.Size !== undefined && Number.isFinite(Number(a.Size)) ? Number(a.Size) : undefined,
      bpm: a.Bpm !== undefined && Number.isFinite(Number(a.Bpm)) ? Number(a.Bpm) : undefined,
    };
    meta.cues.push(cue);
  }

  // Fallback phase from beatgrid POI if Scan Phase wasn't set
  if (meta.phase === undefined && meta.beatgridPos !== undefined) {
    meta.phase = meta.beatgridPos;
  }

  return meta;
}

const KNOWN_AUDIO_TAGS = new Set<AudioEditKind>(['cut', 'mutevocal', 'reverse', 'loop']);

export function parseVdjEditXml(xml: string): VdjEditDocument {
  const editMatch = /<edit\b([^>]*)>/i.exec(xml);
  if (!editMatch) {
    throw new Error('Invalid .vdjedit file: missing <edit> root element.');
  }

  const rootAttrs = parseAttributes(editMatch[1]);
  const source = rootAttrs.source ?? '';
  const sourcesize = Number(rootAttrs.sourcesize ?? 0) || 0;
  const extraEditAttrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(rootAttrs)) {
    if (k !== 'source' && k !== 'sourcesize') {
      extraEditAttrs[k] = v;
    }
  }

  // Strip <dbi> before scanning <audio>/<video> so nested tags don't collide
  const rawDbiXml = extractFullTag(xml, 'dbi') ?? undefined;
  const bodyWithoutDbi = rawDbiXml ? xml.replace(rawDbiXml, '') : xml;

  const audioEdits: AudioEditClip[] = [];
  const rawAudioElements: string[] = [];
  const audioSection = extractSection(bodyWithoutDbi, 'audio');
  if (audioSection !== null) {
    const childRe = /<([A-Za-z_][\w:.-]*)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g;
    let m: RegExpExecArray | null;
    while ((m = childRe.exec(audioSection)) !== null) {
      const tag = m[1].toLowerCase();
      const attrs = parseAttributes(m[2]);
      if (KNOWN_AUDIO_TAGS.has(tag as AudioEditKind)) {
        const extra: Record<string, string> = {};
        for (const [k, v] of Object.entries(attrs)) {
          if (k !== 'pos' && k !== 'length' && k !== 'loop') {
            extra[k] = v;
          }
        }
        const clip: AudioEditClip = {
          id: createClipId('aud'),
          kind: tag as AudioEditKind,
          pos: Number(attrs.pos ?? 0) || 0,
          length: Math.max(0.001, Number(attrs.length ?? 0) || 0),
          ...(tag === 'loop' ? { loop: Math.max(1, Number(attrs.loop ?? 2) || 2) } : {}),
          ...(Object.keys(extra).length > 0 ? { extraAttrs: extra } : {}),
        };
        audioEdits.push(clip);
      } else {
        rawAudioElements.push(m[0].trim());
      }
    }
  }

  const videoClips: VideoEditClip[] = [];
  const rawVideoElements: string[] = [];
  const videoSection = extractSection(bodyWithoutDbi, 'video');
  if (videoSection !== null) {
    const childRe = /<([A-Za-z_][\w:.-]*)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g;
    let m: RegExpExecArray | null;
    while ((m = childRe.exec(videoSection)) !== null) {
      const tag = m[1].toLowerCase();
      const attrs = parseAttributes(m[2]);
      if (tag === 'video') {
        const extra: Record<string, string> = {};
        for (const [k, v] of Object.entries(attrs)) {
          if (
            k !== 'pos' &&
            k !== 'length' &&
            k !== 'source' &&
            k !== 'sourcesize' &&
            k !== 'sourcepos' &&
            k !== 'sourcelen' &&
            k !== 'mode'
          ) {
            extra[k] = v;
          }
        }
        const length = Math.max(0.001, Number(attrs.length ?? 0) || 0);
        const mode = attrs.mode === 'stretch' ? 'stretch' : 'normal';
        const sourcelen =
          attrs.sourcelen !== undefined
            ? Math.max(0.001, Number(attrs.sourcelen) || length)
            : undefined;
        videoClips.push({
          id: createClipId('vid'),
          layer: 0,
          pos: Number(attrs.pos ?? 0) || 0,
          length,
          source: attrs.source ?? '',
          sourcesize: Number(attrs.sourcesize ?? 0) || 0,
          sourcepos: Number(attrs.sourcepos ?? 0) || 0,
          sourcelen,
          mode,
          ...(Object.keys(extra).length > 0 ? { extraAttrs: extra } : {}),
        });
      } else {
        rawVideoElements.push(m[0].trim());
      }
    }
  }

  // Restore multi-layer project comment if this .vdjedit was saved with layered clips by VDJ NLE
  let finalVideoClips = videoClips.sort((a, b) => a.pos - b.pos);
  let videoLayerCount = 2;
  const layerCommentMatch = /<!--\s*vdj-nle-layers:([A-Za-z0-9+/=]+)\s*-->/.exec(xml);
  if (layerCommentMatch) {
    try {
      const jsonStr = decodeBase64Utf8(layerCommentMatch[1]);
      const payload = JSON.parse(jsonStr) as {
        videoLayerCount?: number;
        videoClips?: VideoEditClip[];
      };
      if (Array.isArray(payload.videoClips) && payload.videoClips.length > 0) {
        finalVideoClips = payload.videoClips.map((c) => ({
          ...c,
          id: c.id || createClipId('vid'),
          layer: Math.max(0, Math.round(c.layer ?? 0)),
        }));
      }
      const maxLayer = finalVideoClips.reduce((m, c) => Math.max(m, c.layer ?? 0), 0);
      videoLayerCount = Math.max(2, payload.videoLayerCount ?? 2, maxLayer + 1);
    } catch {
      // Ignore malformed layer metadata comment and fall back to flattened <video> tags
    }
  }

  const meta = rawDbiXml ? parseDbiMetadata(rawDbiXml) : { cues: [] };
  const sortedAudioEdits = audioEdits.sort((a, b) => a.pos - b.pos);

  // Reconstruct paired Video FX Action POI clips, Song Map markers & Automix POIs from <dbi>,
  // mapping VirtualDJ's post-cut/loop edited timestamps back onto Blood Soup's source timeline!
  const videoFxClips = extractVideoFxClipsFromCues(meta.cues, sortedAudioEdits);
  const songMaps = extractSongMapsFromDbi(meta, sortedAudioEdits);
  const automixPois = extractAutomixPoisFromCues(meta.cues, (editedPos) =>
    unmapPoiPositionFromAudioEdits(editedPos, sortedAudioEdits)
  );

  return {
    source,
    sourcesize,
    ...(Object.keys(extraEditAttrs).length > 0 ? { extraEditAttrs } : {}),
    audioEdits: sortedAudioEdits,
    rawAudioElements,
    videoClips: finalVideoClips,
    videoLayerCount,
    videoFxClips,
    songMaps,
    ...(automixPois.length > 0 ? { automixPois } : {}),
    rawVideoElements,
    rawDbiXml,
    meta,
  };
}

/**
 * Pairs VirtualDJ Action POIs (`video_fx_select 'colorize' & video_fx on` + `off`,
 * or `effect_active 'colorize' on` + `off`) into draggable timeline VideoFxActionClip spans
 * when opening an existing .vdjedit. Also supports seamless back-to-back `On` -> `On` transitions.
 */
export function extractVideoFxClipsFromCues(
  cues: VdjCuePoint[],
  audioEdits: AudioEditClip[] = []
): VideoFxActionClip[] {
  const actionCues = cues
    .filter((c) => c.type === 'action' && Boolean(c.action))
    .sort((a, b) => a.pos - b.pos);

  type OpenFx = {
    pos: number;
    vdjName: string;
    syntax: 'effect_active' | 'video_fx_select' | 'custom';
    sliderValue?: number;
    sliders?: Record<number, number>;
    name?: string;
    customOnAction?: string;
  };
  const openByKey = new Map<string, OpenFx>();
  const clips: VideoFxActionClip[] = [];

  const finalizeOpen = (start: OpenFx, endPos: number, customOffAction?: string) => {
    const srcStart = unmapPoiPositionFromAudioEdits(start.pos, audioEdits);
    const srcEnd = unmapPoiPositionFromAudioEdits(endPos, audioEdits);
    if (srcEnd <= srcStart + 0.01) return;
    if (start.syntax === 'custom') {
      clips.push({
        id: createClipId('vfx'),
        preset: 'custom',
        vdjName: start.vdjName,
        label: start.name || start.vdjName,
        pos: srcStart,
        length: srcEnd - srcStart,
        syntax: 'custom',
        customOnAction: start.customOnAction ?? '',
        customOffAction: customOffAction ?? '',
      });
      return;
    }
    const presetId = matchPresetFromVdjName(start.vdjName);
    const presetDef = getVideoFxPreset(presetId);
    clips.push({
      id: createClipId('vfx'),
      preset: presetId,
      vdjName: start.vdjName,
      label:
        presetId === 'custom'
          ? start.name?.replace(/\s+on$/i, '') || start.vdjName
          : presetDef.label,
      pos: srcStart,
      length: srcEnd - srcStart,
      syntax: start.syntax,
      sliderValue: start.sliderValue,
      ...(start.sliders ? { sliders: start.sliders } : {}),
    });
  };

  for (const cue of actionCues) {
    const parsed = parseVdjFxActionString(cue.action!);
    if (!parsed) {
      const customMatch = cue.name?.match(/^(.+?)\s+(On|Off)\s*\(VDJFX\)$/i);
      if (!customMatch) continue;
      const rawLabel = customMatch[1].trim();
      const state = customMatch[2].toLowerCase() as 'on' | 'off';
      const key = `custom:${rawLabel.toLowerCase()}`;
      if (state === 'on') {
        const existing = openByKey.get(key);
        if (existing) {
          finalizeOpen(existing, cue.pos);
        }
        openByKey.set(key, {
          pos: cue.pos,
          vdjName: rawLabel,
          syntax: 'custom',
          name: rawLabel,
          customOnAction: cue.action!,
        });
      } else {
        const start = openByKey.get(key);
        if (start) {
          finalizeOpen(start, cue.pos, cue.action!);
          openByKey.delete(key);
        }
      }
      continue;
    }
    const key = parsed.vdjName.toLowerCase();

    if (parsed.state === 'on') {
      const existing = openByKey.get(key);
      if (existing) {
        // Back-to-back On -> On of same effect (e.g., Colorize hue step without colliding Off)
        finalizeOpen(existing, cue.pos);
      }
      openByKey.set(key, {
        pos: cue.pos,
        vdjName: parsed.vdjName,
        syntax: parsed.syntax,
        sliderValue: parsed.sliderValue,
        sliders: parsed.sliders,
        name: cue.name,
      });
    } else if (parsed.state === 'off') {
      const start = openByKey.get(key);
      if (start) {
        finalizeOpen(start, cue.pos);
        openByKey.delete(key);
      }
    }
  }

  return clips.sort((a, b) => a.pos - b.pos);
}

/**
 * Extracts VirtualDJ `Type="remix"` POIs into structured SongMapMarker items for the
 * Song Maps timeline bar (used for backward compatibility with older `.vdjedit` files).
 */
export function extractSongMapsFromCues(
  cues: VdjCuePoint[],
  audioEdits: AudioEditClip[] = []
): SongMapMarker[] {
  return cues
    .filter((c) => c.type.toLowerCase() === 'remix')
    .sort((a, b) => a.pos - b.pos)
    .map((c) => {
      const kind = inferSongMapKind(c.name);
      const preset = getSongMapPreset(kind);
      const vdjColor = c.color || preset.vdjColor;
      return {
        id: createClipId('songmap'),
        kind,
        name: c.name?.trim() || preset.label,
        pos: unmapPoiPositionFromAudioEdits(c.pos, audioEdits),
        color: displayColorForSongMap(kind, vdjColor),
        vdjColor,
      };
    });
}

/**
 * Extracts Song Maps from `<dbi>` metadata, preferring VirtualDJ's native `<Scan SongMap="..." />`
 * attribute (while preserving custom names/colors from synced `Type="remix"` POIs at matching
 * positions) and falling back seamlessly to `Type="remix"` POIs for legacy `.vdjedit` files.
 */
export function extractSongMapsFromDbi(
  meta: Pick<VdjTrackMeta, 'songMap' | 'cues'>,
  audioEdits: AudioEditClip[] = []
): SongMapMarker[] {
  const fromCues = extractSongMapsFromCues(meta.cues, audioEdits);
  const fromScan = meta.songMap
    ? parseVdjScanSongMap(meta.songMap, {
        mapPos: (editedPos) => unmapPoiPositionFromAudioEdits(editedPos, audioEdits),
        createId: () => createClipId('songmap'),
      })
    : [];

  if (fromScan.length === 0) {
    return fromCues;
  }
  if (fromCues.length === 0) {
    return fromScan;
  }

  // Both <Scan SongMap> and Type="remix" POIs exist: use <Scan SongMap> for exact VirtualDJ
  // section codes/positions, carrying over any custom label or color from a matching remix POI.
  return fromScan.map((sm) => {
    const matchedCue = fromCues.find((c) => Math.abs(c.pos - sm.pos) <= 0.08);
    if (!matchedCue) return sm;
    return {
      ...sm,
      name: matchedCue.name,
      color: matchedCue.color,
      vdjColor: matchedCue.vdjColor,
    };
  });
}

/**
 * Strips all existing Hot Cue (`Type="cue"`) and Remix Point (`Type="remix"`) POIs
 * from a `<dbi>` (or `<Song>`) XML block while preserving beatgrid, automix, loop,
 * and action POIs cleanly.
 */
export function stripHotCuesAndRemixPoisFromDbi(dbiXml: string): {
  dbiXml: string;
  removedCues: number;
  removedRemix: number;
} {
  let removedCues = 0;
  let removedRemix = 0;
  const cleaned = dbiXml.replace(/[ \t]*<Poi\b([^>]*)\/>\r?\n?/gi, (full, attrStr: string) => {
    const attrs = parseAttributes(attrStr);
    const poiType = (attrs.Type || 'cue').toLowerCase();
    if (poiType === 'cue') {
      removedCues++;
      return '';
    }
    if (poiType === 'remix') {
      removedRemix++;
      return '';
    }
    return full;
  });
  return { dbiXml: cleaned, removedCues, removedRemix };
}

/**
 * Strips ONLY `Type="cue"` Hot Cues from a `<dbi>` or `<Song>` XML block while keeping
 * all `Type="remix"`, `Type="beatgrid"`, `Type="automix"`, and `Type="action"` POIs intact.
 */
export function stripHotCuesOnlyFromDbi(dbiXml: string): {
  dbiXml: string;
  removedCues: number;
} {
  let removedCues = 0;
  const cleaned = dbiXml.replace(/[ \t]*<Poi\b([^>]*)\/>\r?\n?/gi, (full, attrStr: string) => {
    const attrs = parseAttributes(attrStr);
    const poiType = (attrs.Type || 'cue').toLowerCase();
    if (poiType === 'cue') {
      removedCues++;
      return '';
    }
    return full;
  });
  return { dbiXml: cleaned, removedCues };
}

/**
 * Removes a single specific `<Poi ... />` matching `type`, `pos` (within 0.003s), and optional
 * `num` / `name` from a `<dbi>` or `<Song>` XML block while leaving all other POIs untouched.
 */
export function removeCueFromDbi(
  dbiXml: string,
  target: Pick<VdjCuePoint, 'pos' | 'type' | 'num' | 'name' | 'point' | 'action'>
): { dbiXml: string; removed: boolean } {
  const targetType = (target.type || 'cue').toLowerCase();
  let removed = false;

  const cleaned = dbiXml.replace(/[ \t]*<Poi\b([^>]*)\/>\r?\n?/gi, (full, attrStr: string) => {
    if (removed) return full;
    const attrs = parseAttributes(attrStr);
    const poiType = (attrs.Type || 'cue').toLowerCase();
    if (poiType !== targetType) return full;

    const pos = Number(attrs.Pos);
    if (!Number.isFinite(pos) || Math.abs(pos - target.pos) > 0.003) return full;

    if (target.num !== undefined && attrs.Num !== undefined) {
      if (Number(attrs.Num) !== target.num) return full;
    }
    if (target.name !== undefined && attrs.Name !== undefined) {
      if (attrs.Name !== target.name) return full;
    }
    if (target.point !== undefined && attrs.Point !== undefined) {
      if (attrs.Point !== target.point) return full;
    }
    if (target.action !== undefined && attrs.Action !== undefined) {
      if (attrs.Action !== target.action) return full;
    }

    removed = true;
    return '';
  });

  return { dbiXml: cleaned, removed };
}

/**
 * Injects paired VirtualDJ Action POIs (`<Poi Type="action" Action="... on" />` and `"... off"`),
 * Song Map sections (both native `<Scan ... SongMap="..." />` and backward-compatible
 * `<Poi Name="..." Pos="..." Color="..." Type="remix" />`), and Automix POIs into a `<dbi>` block:
 * - Removes previously generated VFX Action POIs & old remix POIs first to prevent duplicates
 * - ALWAYS preserves existing Hot Cues (`Type="cue"`)
 * - Omits redundant colliding `Off` POIs when the same effect continues back-to-back
 * - Sorts ALL `<Poi />` elements inside `<dbi>` strictly by Pos ascending (matching VirtualDJ)
 */
export function injectVideoFxPoisIntoDbi(
  dbiXml: string | undefined,
  videoFxClips: VideoFxActionClip[],
  options: {
    targetVdjEditPath?: string;
    hasVideoClips?: boolean;
    audioEdits?: AudioEditClip[];
    songMaps?: SongMapMarker[];
    automixPois?: AutomixPoiMarker[];
    fallbackMeta?: {
      beatDuration?: number;
      phase?: number;
      songLength?: number;
    };
  } = {}
): string | undefined {
  const sortedFx = [...videoFxClips].sort((a, b) => a.pos - b.pos);
  const sortedSongMaps = [...(options.songMaps ?? [])].sort((a, b) => a.pos - b.pos);
  const sortedAutomix = [...(options.automixPois ?? [])].sort((a, b) => a.pos - b.pos);
  const hasExplicitSongMaps = options.songMaps !== undefined;
  const hasExplicitAutomix = options.automixPois !== undefined;
  if (!dbiXml && sortedFx.length === 0 && sortedSongMaps.length === 0 && sortedAutomix.length === 0) {
    return undefined;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const fallbackLenAttr =
    options.fallbackMeta?.songLength && options.fallbackMeta.songLength > 0
      ? ` SongLength="${formatVdjNumber(options.fallbackMeta.songLength)}"`
      : '';
  const fallbackScanLine =
    options.fallbackMeta?.beatDuration && options.fallbackMeta.beatDuration > 0
      ? `\r\n\t\t<Scan Version="801" Bpm="${formatVdjNumber(options.fallbackMeta.beatDuration)}" Phase="${formatVdjNumber(options.fallbackMeta.phase ?? 0)}" Flag="32768" />`
      : '';

  let xml =
    dbiXml?.trim() ??
    `<dbi FilePath="${escapeXmlAttr(options.targetVdjEditPath ?? '')}" Flag="${options.hasVideoClips ? '64' : '16'}">\r\n\t\t<Infos${fallbackLenAttr} LastModified="${nowSec}" />${fallbackScanLine}\r\n\t</dbi>`;

  // When this .vdjedit has video clips, ensure Video flag (0x40 = 64) is set and Karaoke flag (0x20 = 32) is cleared
  if (options.hasVideoClips) {
    xml = xml.replace(/^<dbi\b([^>]*)>/i, (_full, attrStr: string) => {
      const attrs = parseAttributes(attrStr);
      const prevFlag = Number(attrs.Flag ?? 0) || 0;
      attrs.Flag = String((prevFlag & ~32) | 64);
      const serialized = Object.entries(attrs)
        .map(([k, v]) => `${k}="${escapeXmlAttr(v)}"`)
        .join(' ');
      return `<dbi ${serialized}>`;
    });
  }

  // Ensure <Scan> exists if we have fallback beatgrid info, so VirtualDJ doesn't auto-rescan and wipe Song Maps
  if (fallbackScanLine && !/<Scan\b/i.test(xml)) {
    xml = xml.replace(/(<Infos\b[^>]*\/>)/i, `$1${fallbackScanLine}`);
  }

  // Normalize direct child element indentation inside <dbi> to VirtualDJ's \t\t convention
  xml = xml
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line, i, arr) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      if (i === 0 && /^<dbi\b/i.test(trimmed)) return trimmed;
      if (i === arr.length - 1 && /^<\/dbi>$/i.test(trimmed)) return `\t</dbi>`;
      return `\t\t${trimmed}`;
    })
    .filter((l) => l.length > 0)
    .join('\r\n');

  interface SortablePoi {
    pos: number;
    /** 0 = non-action POI (cue/beatgrid/automix/remix), 1 = action OFF, 2 = action ON / other */
    tiePriority: number;
    order: number;
    line: string;
  }

  const allPois: SortablePoi[] = [];
  let orderCounter = 0;

  // Extract all existing <Poi ... /> lines, dropping previously generated VFX Action POIs
  // and old Type="remix" POIs (when songMaps is managed). Existing Type="cue" hot cues are ALWAYS kept.
  xml = xml.replace(/[ \t]*<Poi\b([^>]*)\/>\r?\n?/gi, (_full, attrStr: string) => {
    const attrs = parseAttributes(attrStr);
    const poiType = (attrs.Type || 'cue').toLowerCase();
    if (poiType === 'action' && attrs.Action) {
      if (parseVdjFxActionString(attrs.Action) !== null) {
        return '';
      }
      if (attrs.Name && /\(VDJFX\)$/i.test(attrs.Name)) {
        return '';
      }
    }
    if (hasExplicitSongMaps && poiType === 'remix') {
      return '';
    }
    if (hasExplicitAutomix && poiType === 'automix') {
      return '';
    }
    const pos = Number(attrs.Pos);
    allPois.push({
      pos: Number.isFinite(pos) ? pos : 0,
      tiePriority: poiType === 'action' ? 2 : 0,
      order: orderCounter++,
      line: `\t\t<Poi${attrStr}/>`,
    });
    return '';
  });

  // Inject Song Map sections as both native <Scan SongMap="..." /> and backward-compatible
  // <Poi Name="Intro" Pos="..." Color="..." Type="remix" /> POIs.
  // Sections outside <cut> regions map directly to edited time; if a section fell inside a <cut>,
  // carry the last section inside that cut forward to the cut exit unless another section already
  // begins right after the cut so no audible section loses its Song Map marker!
  const audioEdits = options.audioEdits ?? [];
  const sortedCuts = audioEdits
    .filter((e) => e.kind === 'cut' && e.length > 0.01)
    .sort((a, b) => a.pos - b.pos);

  const directSongMaps: Array<{ sm: SongMapMarker; mappedPos: number }> = [];
  const carriedByCut = new Map<number, { sm: SongMapMarker; mappedPos: number }>();

  for (const sm of sortedSongMaps) {
    const mappedPos = remapPoiPositionForAudioEdits(sm.pos, audioEdits);
    if (mappedPos !== null) {
      directSongMaps.push({ sm, mappedPos });
      continue;
    }
    const cutIdx = sortedCuts.findIndex(
      (c) => sm.pos > c.pos + 0.005 && sm.pos < c.pos + c.length - 0.005
    );
    if (cutIdx >= 0) {
      const cutExitSource = sortedCuts[cutIdx].pos + sortedCuts[cutIdx].length;
      const cutExitMapped = remapPoiPositionForAudioEdits(cutExitSource, audioEdits);
      if (cutExitMapped !== null) {
        // Keep the latest section inside this cut as the active section when audio resumes
        carriedByCut.set(cutIdx, { sm, mappedPos: cutExitMapped });
      }
    }
  }

  const resolvedSongMaps: Array<{ sm: SongMapMarker; mappedPos: number }> = [...directSongMaps];
  for (const carried of carriedByCut.values()) {
    const alreadyCovered = resolvedSongMaps.some(
      (p) => Math.abs(p.mappedPos - carried.mappedPos) <= 0.25
    );
    if (!alreadyCovered) {
      resolvedSongMaps.push(carried);
    }
  }
  resolvedSongMaps.sort((a, b) => a.mappedPos - b.mappedPos);

  const writtenSongMaps: Array<{ sm: SongMapMarker; mappedPos: number }> = [];
  let lastWrittenSongMapPos = -Infinity;
  for (const { sm, mappedPos } of resolvedSongMaps) {
    if (Math.abs(mappedPos - lastWrittenSongMapPos) <= 0.02) continue;
    lastWrittenSongMapPos = mappedPos;
    writtenSongMaps.push({ sm, mappedPos });
    const colorAttr = sm.vdjColor ? ` Color="${escapeXmlAttr(sm.vdjColor)}"` : '';
    allPois.push({
      pos: mappedPos,
      tiePriority: 0,
      order: orderCounter++,
      line: `\t\t<Poi Name="${escapeXmlAttr(sm.name)}" Pos="${formatVdjNumber(mappedPos)}"${colorAttr} Type="remix" />`,
    });
  }

  // Upsert or remove VirtualDJ native SongMap="..." attribute inside <Scan ... />
  if (hasExplicitSongMaps) {
    const lastSecPos =
      writtenSongMaps.length > 0 ? writtenSongMaps[writtenSongMaps.length - 1].mappedPos : 0;
    let songMapDuration: number | undefined;
    const rawLen = options.fallbackMeta?.songLength;
    if (rawLen && rawLen > 0) {
      const editedCand =
        audioEdits.length > 0 ? computeEditedDuration(rawLen, audioEdits) : rawLen;
      if (editedCand > lastSecPos + 0.5) {
        songMapDuration = editedCand;
      } else if (rawLen > lastSecPos + 0.5) {
        songMapDuration = rawLen;
      }
    }
    const serializedSongMap = serializeVdjScanSongMap(
      writtenSongMaps.map(({ sm, mappedPos }) => ({ ...sm, pos: mappedPos })),
      songMapDuration
    );

    if (serializedSongMap) {
      const escapedSm = escapeXmlAttr(serializedSongMap);
      if (/<Scan\b/i.test(xml)) {
        xml = xml.replace(/<Scan\b([^>]*?)\s*\/>/i, (_full, attrStr: string) => {
          if (/\bSongMap="[^"]*"/i.test(attrStr)) {
            return `<Scan${attrStr.replace(/\bSongMap="[^"]*"/i, `SongMap="${escapedSm}"`)} />`;
          }
          const trimmedAttrs = attrStr.trimEnd();
          return `<Scan${trimmedAttrs} SongMap="${escapedSm}" />`;
        });
      } else if (/<Infos\b[^>]*\/>/i.test(xml)) {
        xml = xml.replace(
          /(<Infos\b[^>]*\/>)/i,
          `$1\r\n\t\t<Scan Version="801" SongMap="${escapedSm}" Flag="32768" />`
        );
      } else {
        xml = xml.replace(
          /(<dbi\b[^>]*>)/i,
          `$1\r\n\t\t<Scan Version="801" SongMap="${escapedSm}" Flag="32768" />`
        );
      }
    } else if (/<Scan\b[^>]*\bSongMap="[^"]*"/i.test(xml)) {
      xml = xml.replace(/<Scan\b([^>]*?)\s*\/>/i, (_full, attrStr: string) => {
        const stripped = attrStr.replace(/\s*\bSongMap="[^"]*"/i, '').trimEnd();
        return `<Scan${stripped} />`;
      });
    }
  }

  // Inject Automix POIs (<Poi Pos="..." Type="automix" Point="..." />) mapped through Track Cleaner cuts/loops
  if (hasExplicitAutomix) {
    for (const am of sortedAutomix) {
      let mappedPos = remapPoiPositionForAudioEdits(am.pos, audioEdits);
      if (mappedPos === null) {
        const cutIdx = sortedCuts.findIndex(
          (c) => am.pos > c.pos + 0.005 && am.pos < c.pos + c.length - 0.005
        );
        if (cutIdx >= 0) {
          const isOut = am.point.endsWith('End');
          const boundarySource = isOut
            ? sortedCuts[cutIdx].pos
            : sortedCuts[cutIdx].pos + sortedCuts[cutIdx].length;
          mappedPos = remapPoiPositionForAudioEdits(boundarySource, audioEdits);
        }
      }
      if (mappedPos === null) continue;
      allPois.push({
        pos: mappedPos,
        tiePriority: 0,
        order: orderCounter++,
        line: `\t\t<Poi Pos="${formatVdjNumber(mappedPos)}" Type="automix" Point="${escapeXmlAttr(am.point)}" />`,
      });
    }
  }

  // Map VFX clips through Track Cleaner audio edits first so we can detect back-to-back chains
  const mappedFx: Array<{
    fx: VideoFxActionClip;
    key: string;
    mappedStart: number;
    mappedEnd: number;
  }> = [];

  for (const fx of sortedFx) {
    const mappedStart = remapPoiPositionForAudioEdits(fx.pos, audioEdits);
    const mappedEnd = remapPoiPositionForAudioEdits(fx.pos + fx.length, audioEdits);
    if (mappedStart === null || mappedEnd === null || mappedEnd <= mappedStart + 0.005) {
      continue;
    }
    mappedFx.push({
      fx,
      key: (fx.vdjName || fx.preset).trim().toLowerCase(),
      mappedStart,
      mappedEnd,
    });
  }

  for (let i = 0; i < mappedFx.length; i++) {
    const cur = mappedFx[i];
    const { onAction, offAction } = buildVdjFxActionStrings(cur.fx);
    const suffix = cur.fx.syntax === 'custom' ? ' (VDJFX)' : '';
    const onName = `${cur.fx.label} On${suffix}`;
    const offName = `${cur.fx.label} Off${suffix}`;

    allPois.push({
      pos: cur.mappedStart,
      tiePriority: 2,
      order: orderCounter++,
      line: `\t\t<Poi Name="${escapeXmlAttr(onName)}" Pos="${formatVdjNumber(cur.mappedStart)}" Num="-1" Type="action" Action="${escapeXmlAttr(onAction)}" />`,
    });

    // If another clip of the EXACT same effect starts immediately at cur.mappedEnd,
    // omit the colliding Off POI so VirtualDJ transitions smoothly without flickering off!
    const hasImmediateSameFxNext = mappedFx.some(
      (other, j) =>
        j > i &&
        other.key === cur.key &&
        Math.abs(other.mappedStart - cur.mappedEnd) <= 0.03
    );

    if (!hasImmediateSameFxNext) {
      allPois.push({
        pos: cur.mappedEnd,
        tiePriority: 1,
        order: orderCounter++,
        line: `\t\t<Poi Name="${escapeXmlAttr(offName)}" Pos="${formatVdjNumber(cur.mappedEnd)}" Num="-1" Type="action" Action="${escapeXmlAttr(offAction)}" />`,
      });
    }
  }

  if (allPois.length === 0) return xml;

  // Sort strictly by Pos ascending (matching VirtualDJ's database.xml & <dbi> ordering)
  allPois.sort((a, b) => {
    const diff = a.pos - b.pos;
    if (Math.abs(diff) > 1e-6) return diff;
    if (a.tiePriority !== b.tiePriority) return a.tiePriority - b.tiePriority;
    return a.order - b.order;
  });

  const insertBlock = `${allPois.map((p) => p.line).join('\r\n')}\r\n\t</dbi>`;
  return xml.replace(/[ \t]*<\/dbi>\s*$/i, () => insertBlock);
}

function encodeBase64Utf8(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function decodeBase64Utf8(b64: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(b64, 'base64').toString('utf8');
  }
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function serializeExtraAttrs(extra?: Record<string, string>): string {
  if (!extra) return '';
  return Object.entries(extra)
    .map(([k, v]) => ` ${k}="${escapeXmlAttr(v)}"`)
    .join('');
}

export function serializeVdjEditXml(
  doc: VdjEditDocument,
  options?: { hiddenVideoLayers?: Set<number> }
): string {
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];

  const editAttrs = [
    `source="${escapeXmlAttr(doc.source)}"`,
    `sourcesize="${Math.max(0, Math.round(doc.sourcesize))}"`,
  ];
  if (doc.extraEditAttrs) {
    for (const [k, v] of Object.entries(doc.extraEditAttrs)) {
      editAttrs.push(`${k}="${escapeXmlAttr(v)}"`);
    }
  }
  lines.push(`<edit ${editAttrs.join(' ')}>`);

  // <audio> section
  const sortedAudio = [...doc.audioEdits].sort((a, b) => a.pos - b.pos);
  if (sortedAudio.length > 0 || doc.rawAudioElements.length > 0) {
    lines.push('\t<audio>');
    for (const clip of sortedAudio) {
      const attrs = [
        `pos="${formatVdjNumber(clip.pos)}"`,
        `length="${formatVdjNumber(clip.length)}"`,
      ];
      if (clip.kind === 'loop') {
        attrs.push(`loop="${Math.max(1, Math.round(clip.loop ?? 2))}"`);
      }
      lines.push(`\t\t<${clip.kind} ${attrs.join(' ')}${serializeExtraAttrs(clip.extraAttrs)} />`);
    }
    for (const raw of doc.rawAudioElements) {
      lines.push(`\t\t${raw}`);
    }
    lines.push('\t</audio>');
  }

  // <video> section — flatten multi-layer clips cleanly for 100% VirtualDJ compatibility
  const hasMultiLayer = doc.videoClips.some((c) => (c.layer ?? 0) > 0);
  const hasHidden = (options?.hiddenVideoLayers?.size ?? 0) > 0;
  const exportVideoClips =
    hasMultiLayer || hasHidden
      ? flattenVideoLayers(doc.videoClips, options?.hiddenVideoLayers)
      : [...doc.videoClips].sort((a, b) => a.pos - b.pos);

  if (exportVideoClips.length > 0 || doc.rawVideoElements.length > 0) {
    lines.push('\t<video>');
    for (const clip of exportVideoClips) {
      const attrs = [
        `pos="${formatVdjNumber(clip.pos)}"`,
        `length="${formatVdjNumber(clip.length)}"`,
        `source="${escapeXmlAttr(clip.source)}"`,
        `sourcesize="${Math.max(0, Math.round(clip.sourcesize))}"`,
        `sourcepos="${formatVdjNumber(clip.sourcepos)}"`,
      ];
      if (clip.mode === 'stretch') {
        const slen = clip.sourcelen ?? clip.length;
        attrs.push(`sourcelen="${formatVdjNumber(slen)}"`);
        attrs.push(`mode="stretch"`);
      }
      lines.push(`\t\t<video ${attrs.join(' ')}${serializeExtraAttrs(clip.extraAttrs)} />`);
    }
    for (const raw of doc.rawVideoElements) {
      lines.push(`\t\t${raw}`);
    }
    lines.push('\t</video>');
  }

  // Preserve <dbi> block (and inject Video FX Action POIs + Song Maps cleanly!)
  const finalDbi = injectVideoFxPoisIntoDbi(doc.rawDbiXml, doc.videoFxClips ?? [], {
    targetVdjEditPath: doc.meta.filePath,
    hasVideoClips: exportVideoClips.length > 0,
    audioEdits: doc.audioEdits,
    songMaps: doc.songMaps,
    automixPois: doc.automixPois,
    fallbackMeta: {
      beatDuration: doc.meta.beatDuration,
      phase: doc.meta.phase,
      songLength: doc.meta.songLength,
    },
  });

  if (finalDbi) {
    const indented = finalDbi
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line, i) => (i === 0 ? `\t${line.trimStart()}` : line))
      .join('\r\n');
    lines.push(indented);
  }

  // Preserve un-flattened multi-layer layout in an XML comment (ignored by VirtualDJ)
  if (hasMultiLayer || doc.videoLayerCount > 2) {
    const payload = encodeBase64Utf8(
      JSON.stringify({
        videoLayerCount: doc.videoLayerCount,
        videoClips: doc.videoClips,
      })
    );
    lines.push(`\t<!-- vdj-nle-layers:${payload} -->`);
  }

  lines.push('</edit>');
  let result = `${lines.join('\r\n')}\r\n`;

  // Stamp accurate .vdjedit UTF-8 FileSize onto <dbi ...> so VirtualDJ never sees the source MP3's size
  if (finalDbi && /<dbi\b/i.test(result)) {
    const stampSize = (xmlText: string, byteSize: number): string =>
      xmlText.replace(/<dbi\b([^>]*)>/i, (_m, attrStr: string) => {
        if (/\bFileSize="[^"]*"/i.test(attrStr)) {
          return `<dbi${attrStr.replace(/\bFileSize="[^"]*"/i, `FileSize="${byteSize}"`)}>`;
        }
        return `<dbi${attrStr} FileSize="${byteSize}">`;
      });

    const encoder = new TextEncoder();
    for (let iter = 0; iter < 5; iter++) {
      const byteLen = encoder.encode(result).length;
      result = stampSize(result, byteLen);
      if (encoder.encode(result).length === byteLen) break;
    }
  }

  return result;
}

/**
 * Remaps an original song's POI timestamp through Track Cleaner <cut> and <loop> edits.
 * Returns null if the POI fell strictly inside a removed <cut> section.
 */
export function remapPoiPositionForAudioEdits(
  origPos: number,
  audioEdits: AudioEditClip[]
): number | null {
  if (audioEdits.length === 0) return origPos;

  const sorted = [...audioEdits].sort((a, b) => a.pos - b.pos);
  let delta = 0;

  for (const edit of sorted) {
    const start = edit.pos;
    const end = edit.pos + edit.length;
    if (edit.kind === 'cut') {
      if (origPos > start + 0.005 && origPos < end - 0.005) {
        // POI sits inside a removed section
        return null;
      }
      if (origPos >= end - 0.005) {
        delta -= edit.length;
      }
    } else if (edit.kind === 'loop') {
      const repeats = Math.max(1, Math.round(edit.loop ?? 2));
      if (origPos >= end - 0.005) {
        delta += edit.length * (repeats - 1);
      }
    }
  }

  return Math.max(0, origPos + delta);
}

/**
 * Inverse of remapPoiPositionForAudioEdits: converts a VirtualDJ post-cut/loop edited POI timestamp
 * (stored inside a .vdjedit's <dbi>) back to Remix Soup's source timeline position so opening and
 * re-saving an edit with <cut>/<loop> sections preserves every Song Phase and Video FX span!
 */
export function unmapPoiPositionFromAudioEdits(
  editedPos: number,
  audioEdits: AudioEditClip[]
): number {
  if (audioEdits.length === 0) return editedPos;

  const sorted = [...audioEdits].sort((a, b) => a.pos - b.pos);
  let srcPos = editedPos;

  for (const edit of sorted) {
    if (edit.kind === 'cut') {
      // Anything at or after the cut seam in edited time came from after the removed segment
      if (srcPos >= edit.pos - 0.005) {
        srcPos += edit.length;
      }
    } else if (edit.kind === 'loop') {
      const repeats = Math.max(1, Math.round(edit.loop ?? 2));
      const extraLen = edit.length * (repeats - 1);
      if (extraLen <= 0) continue;
      const loopStart = edit.pos;
      const loopExpandedEnd = edit.pos + edit.length * repeats;
      if (srcPos >= loopExpandedEnd - 0.005) {
        srcPos -= extraLen;
      } else if (srcPos > loopStart + edit.length) {
        // Inside an added repeat iteration -> fold back into the original loop body
        srcPos = loopStart + ((srcPos - loopStart) % edit.length);
      }
    }
  }

  return Math.max(0, srcPos);
}

/**
 * Converts a VirtualDJ <Song ...>...</Song> block (from database.xml) OR updates an existing
 * <dbi ...>...</dbi> block so that saving a .vdjedit copies all original song metadata
 * (Tags, Infos, Comment, Scan, Link, Cover) and all <Poi> hot cues / beatgrids cleanly!
 */
export function buildDbiXmlForSave(params: {
  sourceSongOrDbiXml: string;
  targetVdjEditPath: string;
  hasVideoClips: boolean;
  audioEdits: AudioEditClip[];
  /** When true, remaps <Poi Pos="..."> timestamps through <cut> and <loop> edits */
  remapPoisFromOriginal: boolean;
  sourceDuration?: number;
}): { dbiXml: string; poiCount: number } {
  const {
    sourceSongOrDbiXml,
    targetVdjEditPath,
    hasVideoClips,
    audioEdits,
    remapPoisFromOriginal,
    sourceDuration,
  } = params;

  let xml = sourceSongOrDbiXml.trim();

  // 1. Convert <Song ...>...</Song> -> <dbi ...>...</dbi>
  xml = xml.replace(/^<Song\b/i, '<dbi').replace(/<\/Song>\s*$/i, '</dbi>');

  // 2. Update FilePath="..." and ensure Video bitmask flag (0x40 = 64) is set & Karaoke flag (0x20 = 32) is cleared
  xml = xml.replace(/^<dbi\b([^>]*)>/i, (_full, attrStr: string) => {
    const attrs = parseAttributes(attrStr);
    if (targetVdjEditPath) {
      attrs.FilePath = targetVdjEditPath;
    }
    if (hasVideoClips) {
      const prevFlag = Number(attrs.Flag ?? 0) || 0;
      attrs.Flag = String((prevFlag & ~32) | 64);
    }
    const serialized = Object.entries(attrs)
      .map(([k, v]) => `${k}="${escapeXmlAttr(v)}"`)
      .join(' ');
    return `<dbi ${serialized}>`;
  });

  // 2.5. Stamp fresh LastModified timestamp on <Infos /> so VirtualDJ sees <dbi> as newer than stale DB caches
  const nowSec = Math.floor(Date.now() / 1000);
  if (/<Infos\b/i.test(xml)) {
    xml = xml.replace(/<Infos\b([^>]*)\/>/i, (_full, attrStr: string) => {
      if (/\bLastModified="[^"]*"/i.test(attrStr)) {
        return `<Infos${attrStr.replace(/\bLastModified="[^"]*"/i, `LastModified="${nowSec}"`)}/>`;
      }
      return `<Infos${attrStr} LastModified="${nowSec}" />`;
    });
  } else {
    xml = xml.replace(/(<dbi\b[^>]*>)/i, `$1\r\n\t\t<Infos LastModified="${nowSec}" />`);
  }

  // 3. Remap <Poi Pos="..." /> timestamps if building from original song + audio cuts/loops exist
  let poiCount = 0;
  const hasTimeShiftEdits =
    remapPoisFromOriginal &&
    audioEdits.some((e) => e.kind === 'cut' || e.kind === 'loop');

  if (hasTimeShiftEdits) {
    xml = xml.replace(/[ \t]*<Poi\b([^>]*)\/>\r?\n?/gi, (line, attrStr: string) => {
      const posMatch = /\bPos="([^"]+)"/i.exec(attrStr);
      if (!posMatch) return line;
      const origPos = Number(posMatch[1]);
      if (!Number.isFinite(origPos)) return line;
      const mapped = remapPoiPositionForAudioEdits(origPos, audioEdits);
      if (mapped === null) {
        return '';
      }
      poiCount++;
      return line.replace(/\bPos="[^"]+"/i, `Pos="${formatVdjNumber(mapped)}"`);
    });

    // Also update SongLength inside <Infos ... /> to reflect cut/loop output length
    if (sourceDuration && sourceDuration > 0) {
      const editedLen = computeEditedDuration(sourceDuration, audioEdits);
      xml = xml.replace(
        /(<Infos\b[^>]*\bSongLength=")[^"]+(")/i,
        `$1${formatVdjNumber(editedLen)}$2`
      );
    }
  } else {
    const matches = xml.match(/<Poi\b[^>]*\/>/gi);
    poiCount = matches ? matches.length : 0;
  }

  return { dbiXml: xml, poiCount };
}

export function createEmptyDocument(
  source = '',
  sourcesize = 0,
  meta?: Partial<VdjTrackMeta>
): VdjEditDocument {
  return {
    source,
    sourcesize,
    audioEdits: [],
    rawAudioElements: [],
    videoClips: [],
    videoLayerCount: 2,
    videoFxClips: [],
    songMaps: [],
    rawVideoElements: [],
    meta: {
      cues: [],
      ...meta,
    },
  };
}

/**
 * Computes the next incremented versioned .vdjedit path so VirtualDJ treats it as a fresh file
 * and immediately imports all updated <dbi> Remix Points & Video FX Action POIs.
 * Examples:
 * - "D:\\Song (Edit).vdjedit" -> "D:\\Song (Edit) v2.vdjedit"
 * - "D:\\Song (Edit) v2.vdjedit" -> "D:\\Song (Edit) v3.vdjedit"
 * - "D:\\Song (Edit v2).vdjedit" -> "D:\\Song (Edit v3).vdjedit"
 */
export function computeNextVersionedPath(filePath: string): {
  nextPath: string;
  versionNumber: number;
} {
  const extMatch = /\.vdjedit$/i.exec(filePath);
  const ext = extMatch ? extMatch[0] : '.vdjedit';
  const stem = extMatch ? filePath.slice(0, -ext.length) : filePath;

  // Pattern 1: trailing " v2", "_v2", "-v2"
  const trailingV = /^(.*?)([\s_-]v)(\d+)$/i.exec(stem);
  if (trailingV) {
    const nextNum = Number(trailingV[3]) + 1;
    return {
      nextPath: `${trailingV[1]}${trailingV[2]}${nextNum}${ext}`,
      versionNumber: nextNum,
    };
  }

  // Pattern 2: parenthesized "(... v2)"
  const parenV = /^(.*?\([^)]*?[\s_-]v)(\d+)\)$/i.exec(stem);
  if (parenV) {
    const nextNum = Number(parenV[2]) + 1;
    return {
      nextPath: `${parenV[1]}${nextNum})${ext}`,
      versionNumber: nextNum,
    };
  }

  return {
    nextPath: `${stem} v2${ext}`,
    versionNumber: 2,
  };
}
