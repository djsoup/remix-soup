import type { AudioEditClip, AutomixPoiMarker, AutomixPointKind, VdjCuePoint } from './types';

export interface AutomixPointDef {
  point: AutomixPointKind;
  label: string;
  shortLabel: string;
  side: 'in' | 'out';
  color: string;
  description: string;
}

export const AUTOMIX_POINT_DEFS: AutomixPointDef[] = [
  {
    point: 'realStart',
    label: 'Real Start',
    shortLabel: 'Real In',
    side: 'in',
    color: '#38bdf8',
    description: 'First audible beat / true start of the track',
  },
  {
    point: 'cutStart',
    label: 'Cut Start',
    shortLabel: 'Cut In',
    side: 'in',
    color: '#f97316',
    description: 'Instant smart-cut mix-in point',
  },
  {
    point: 'fadeStart',
    label: 'Fade Start',
    shortLabel: 'Fade In',
    side: 'in',
    color: '#22c55e',
    description: 'Crossfade / fade-in mix-in point',
  },
  {
    point: 'tempoStart',
    label: 'Tempo Start',
    shortLabel: 'Tempo In',
    side: 'in',
    color: '#a855f7',
    description: 'Beat-matched tempo mix-in point',
  },
  {
    point: 'tempoEnd',
    label: 'Tempo End',
    shortLabel: 'Tempo Out',
    side: 'out',
    color: '#c084fc',
    description: 'Beat-matched tempo mix-out point',
  },
  {
    point: 'fadeEnd',
    label: 'Fade End',
    shortLabel: 'Fade Out',
    side: 'out',
    color: '#10b981',
    description: 'Crossfade / fade-out mix-out point',
  },
  {
    point: 'cutEnd',
    label: 'Cut End',
    shortLabel: 'Cut Out',
    side: 'out',
    color: '#fb923c',
    description: 'Instant smart-cut mix-out point',
  },
  {
    point: 'realEnd',
    label: 'Real End',
    shortLabel: 'Real Out',
    side: 'out',
    color: '#0ea5e9',
    description: 'True end of the track before silence',
  },
];

const AUTOMIX_KIND_SET = new Set<string>(AUTOMIX_POINT_DEFS.map((d) => d.point));

export function isAutomixPointKind(val?: string): val is AutomixPointKind {
  return Boolean(val && AUTOMIX_KIND_SET.has(val));
}

export function getAutomixPointDef(point: AutomixPointKind): AutomixPointDef {
  return AUTOMIX_POINT_DEFS.find((d) => d.point === point) ?? AUTOMIX_POINT_DEFS[0];
}

/**
 * Picks the most useful next Automix point kind to insert at `atPos` given existing markers.
 * First half of track favors In points (fadeStart -> tempoStart -> cutStart -> realStart);
 * second half favors Out points (fadeEnd -> tempoEnd -> cutEnd -> realEnd).
 */
export function suggestNextAutomixPoint(
  existing: AutomixPoiMarker[],
  atPos: number,
  duration: number
): AutomixPointKind {
  const used = new Set(existing.map((m) => m.point));
  const preferOut = duration > 0 && atPos >= duration * 0.5;
  const order: AutomixPointKind[] = preferOut
    ? ['fadeEnd', 'tempoEnd', 'cutEnd', 'realEnd', 'fadeStart', 'tempoStart', 'cutStart', 'realStart']
    : ['fadeStart', 'tempoStart', 'cutStart', 'realStart', 'fadeEnd', 'tempoEnd', 'cutEnd', 'realEnd'];
  return order.find((k) => !used.has(k)) ?? (preferOut ? 'fadeEnd' : 'fadeStart');
}

/**
 * Extracts all VirtualDJ `Type="automix"` POIs from parsed cues into editable AutomixPoiMarker items.
 */
export function extractAutomixPoisFromCues(
  cues: VdjCuePoint[],
  unmapPos?: (editedPos: number) => number
): AutomixPoiMarker[] {
  const list: AutomixPoiMarker[] = [];
  let idx = 0;
  for (const c of cues) {
    if ((c.type || '').toLowerCase() !== 'automix') continue;
    if (!isAutomixPointKind(c.point)) continue;
    const pos = Math.max(0, unmapPos ? unmapPos(c.pos) : c.pos);
    list.push({
      id: `amx_${idx++}_${c.point}`,
      point: c.point,
      pos,
    });
  }
  return list.sort((a, b) => a.pos - b.pos);
}

/**
 * Keeps at most one marker per AutomixPointKind? VirtualDJ uses one per point type (`fadeStart`, etc.),
 * so replacing an existing marker of the same point kind keeps the track 100% clean for VirtualDJ.
 */
export function upsertAutomixPoi(
  existing: AutomixPoiMarker[],
  next: AutomixPoiMarker
): AutomixPoiMarker[] {
  const filtered = existing.filter((m) => m.id !== next.id && m.point !== next.point);
  return [...filtered, next].sort((a, b) => a.pos - b.pos);
}

export type _UnusedAudioEditImport = AudioEditClip;
