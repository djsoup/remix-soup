import type { SelectionItem } from './types';

/**
 * Returns a stable unique key for a selectable timeline item (distinguishing
 * individual lyric words from their parent lyric sentence).
 */
export function selectionItemKey(item: SelectionItem): string {
  if (item.kind === 'lyric' && item.wordId) {
    return `lyric:${item.id}:${item.wordId}`;
  }
  return `${item.kind}:${item.id}`;
}

/**
 * Deduplicates selection items while preserving insertion order.
 */
export function dedupeSelectionItems(items: SelectionItem[]): SelectionItem[] {
  const seen = new Set<string>();
  const out: SelectionItem[] = [];
  for (const item of items) {
    const key = selectionItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Toggles an item in a multi-selection array (used by Shift+Click / Ctrl+Click).
 */
export function toggleSelectionItem(
  current: SelectionItem[],
  item: SelectionItem
): SelectionItem[] {
  const targetKey = selectionItemKey(item);
  const exists = current.some((c) => selectionItemKey(c) === targetKey);
  if (exists) {
    return current.filter((c) => selectionItemKey(c) !== targetKey);
  }
  return normalizeMarqueeSelection([...current, item]);
}

/**
 * Normalizes marquee / multi-selection hits:
 * - Deduplicates identical entries
 * - When a whole lyric sentence is selected, drops redundant child word entries
 *   for that same line so group moves never double-shift words.
 */
export function normalizeMarqueeSelection(hits: SelectionItem[]): SelectionItem[] {
  const deduped = dedupeSelectionItems(hits);
  const wholeLyricIds = new Set<string>();
  for (const item of deduped) {
    if (item.kind === 'lyric' && !item.wordId) {
      wholeLyricIds.add(item.id);
    }
  }
  if (wholeLyricIds.size === 0) return deduped;
  return deduped.filter(
    (item) => !(item.kind === 'lyric' && item.wordId && wholeLyricIds.has(item.id))
  );
}
