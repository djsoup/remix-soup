import type { LyricLine, LyricWord, TrackLyricsData } from './types';

/**
 * Common explicit words flagged for 1-click Track Cleaner vocal muting (<mutevocal>).
 * Matched case-insensitively against punctuation-stripped word tokens.
 */
const EXPLICIT_STEMS = [
  /^fuck/i,
  /^motherfuck/i,
  /^shit/i,
  /^bullshit/i,
  /^bitch/i,
  /^asshole/i,
  /^bastard/i,
  /^cunt/i,
  /^dick/i,
  /^cock$/i,
  /^pussy/i,
  /^whore/i,
  /^slut/i,
  /^nigg/i,
  /^hoe[sz]?$/i,
  /^titt(?:y|ies)$/i,
  /^goddamn/i,
];

export function isExplicitLyricWord(word: string): boolean {
  const cleaned = word.replace(/^[^a-zA-Z0-9']+|[^a-zA-Z0-9']+$/g, '');
  if (!cleaned) return false;
  return EXPLICIT_STEMS.some((re) => re.test(cleaned));
}

/**
 * Parses VirtualDJ's extra.db word-by-word lyric format:
 *   [14.95-15.15] I
 *   [15.21-15.33] had
 *   [15.41-15.81] visions,
 *
 * Also supports standard .lrc sidecar files:
 *   [00:14.95] I had visions
 */
export function parseVdjLyricsText(rawText: string): {
  words: LyricWord[];
  lines: LyricLine[];
} {
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');
  const words: LyricWord[] = [];
  const lrcTimedLines: Array<{ start: number; text: string }> = [];

  // 1. VirtualDJ extra.db word-level lines: [startSec-endSec] word
  const vdjWordRe = /^\s*\[(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\]\s*(.+?)\s*$/;
  // 2. Standard .lrc lines: [mm:ss.xx] text
  const lrcLineRe = /^\s*\[(\d{1,3}):(\d{2}(?:\.\d+)?)\]\s*(.*)$/;

  for (const raw of rawLines) {
    if (!raw.trim()) continue;
    const wm = vdjWordRe.exec(raw);
    if (wm) {
      const start = Number(wm[1]);
      const end = Math.max(start + 0.05, Number(wm[2]));
      const text = wm[3].trim();
      if (Number.isFinite(start) && Number.isFinite(end) && text) {
        words.push({
          id: `lw_${words.length}`,
          start,
          end,
          text,
          explicit: isExplicitLyricWord(text),
        });
      }
      continue;
    }

    const lm = lrcLineRe.exec(raw);
    if (lm) {
      const mins = Number(lm[1]);
      const secs = Number(lm[2]);
      const text = lm[3].trim();
      if (Number.isFinite(mins) && Number.isFinite(secs)) {
        lrcTimedLines.push({ start: mins * 60 + secs, text });
      }
    }
  }

  // Case A: Word-by-word VirtualDJ extra.db lyrics -> group into readable synced lines!
  if (words.length > 0) {
    words.sort((a, b) => a.start - b.start);
    const lines: LyricLine[] = [];
    let bucket: LyricWord[] = [];

    const flushBucket = () => {
      if (bucket.length === 0) return;
      const start = bucket[0].start;
      const end = bucket[bucket.length - 1].end;
      const text = bucket.map((w) => w.text).join(' ');
      lines.push({
        id: `ll_${lines.length}`,
        start,
        end,
        words: bucket,
        text,
        hasExplicit: bucket.some((w) => w.explicit),
      });
      bucket = [];
    };

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const prev = bucket[bucket.length - 1];
      if (prev) {
        const gap = w.start - prev.end;
        const prevEndedSentence = /[.!?]$/.test(prev.text);
        const prevCommaLong = /[,;:]$/.test(prev.text) && bucket.length >= 6;
        if (gap > 1.25 || prevEndedSentence || prevCommaLong || bucket.length >= 9) {
          flushBucket();
        }
      }
      bucket.push(w);
    }
    flushBucket();

    return { words, lines };
  }

  // Case B: Standard .lrc line-level lyrics fallback (supports blank [mm:ss.xx] clear-line markers)
  if (lrcTimedLines.length > 0) {
    lrcTimedLines.sort((a, b) => a.start - b.start);
    const lines: LyricLine[] = [];
    const fallbackWords: LyricWord[] = [];

    for (let i = 0; i < lrcTimedLines.length; i++) {
      const cur = lrcTimedLines[i];
      if (!cur.text) continue; // blank line acts as end-time marker for previous line
      const next = lrcTimedLines[i + 1];
      let end: number;
      if (next && !next.text) {
        end = Math.max(cur.start + 0.15, next.start);
      } else if (next) {
        end = Math.max(cur.start + 0.5, Math.min(cur.start + 6, next.start - 0.05));
      } else {
        end = cur.start + 4;
      }
      const tokens = cur.text.split(/\s+/).filter(Boolean);
      const step = tokens.length > 0 ? (end - cur.start) / tokens.length : end - cur.start;
      const lineWords: LyricWord[] = tokens.map((tok, j) => {
        const lw: LyricWord = {
          id: `lw_${fallbackWords.length + j}`,
          start: cur.start + j * step,
          end: cur.start + (j + 1) * step,
          text: tok,
          explicit: isExplicitLyricWord(tok),
        };
        return lw;
      });
      fallbackWords.push(...lineWords);
      lines.push({
        id: `ll_${lines.length}`,
        start: cur.start,
        end,
        words: lineWords,
        text: cur.text,
        hasExplicit: lineWords.some((w) => w.explicit),
      });
    }
    return { words: fallbackWords, lines };
  }

  return { words: [], lines: [] };
}

const MIN_LYRIC_DURATION = 0.15;
const MIN_WORD_DURATION = 0.04;
const WORD_GAP_EPS = 0.01;

function roundLyricTime(t: number): number {
  return Math.max(0, Math.round(t * 1000) / 1000);
}

/**
 * Recomputes a lyric line's start/end bounds, text, and explicit flag strictly from its words.
 * Tightens line bounds when first/last words move inward.
 */
function syncLineBoundsFromWords(line: LyricLine, words: LyricWord[]): LyricLine {
  const sorted = [...words]
    .filter((w) => w.text.trim().length > 0)
    .sort((a, b) => a.start - b.start);
  if (sorted.length === 0) {
    return { ...line, words: [], text: '', hasExplicit: false };
  }
  const start = roundLyricTime(Math.max(0, sorted[0].start));
  const rawEnd = sorted[sorted.length - 1].end;
  const end = roundLyricTime(Math.max(start + MIN_LYRIC_DURATION, rawEnd));
  return {
    ...line,
    start,
    end,
    text: sorted.map((w) => w.text).join(' '),
    words: sorted,
    hasExplicit: sorted.some((w) => Boolean(w.explicit)),
  };
}

function distributeWordsAcrossSpan(
  tokens: string[],
  start: number,
  end: number,
  lineId: string
): LyricWord[] {
  const safeStart = roundLyricTime(start);
  const safeEnd = roundLyricTime(Math.max(safeStart + MIN_LYRIC_DURATION, end));
  if (tokens.length === 0) return [];
  const weights = tokens.map((tok) => Math.max(1, tok.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const totalSpan = safeEnd - safeStart;
  let cursor = safeStart;
  return tokens.map((tok, idx) => {
    const share = (weights[idx] / totalWeight) * totalSpan;
    const wStart = roundLyricTime(cursor);
    const wEnd =
      idx === tokens.length - 1
        ? safeEnd
        : roundLyricTime(Math.max(wStart + 0.03, cursor + share));
    cursor = wEnd;
    return {
      id: `${lineId}_w${idx}`,
      start: wStart,
      end: Math.max(wStart + 0.03, wEnd),
      text: tok,
      explicit: isExplicitLyricWord(tok),
    };
  });
}

/**
 * Rebuilds a clean sorted TrackLyricsData structure from edited LyricLine items.
 */
export function rebuildLyricsData(
  base: TrackLyricsData | null | undefined,
  nextLines: LyricLine[]
): TrackLyricsData {
  const sortedLines = [...nextLines]
    .map((line) => {
      const words = [...line.words].sort((a, b) => a.start - b.start);
      const start = roundLyricTime(line.start);
      const end = roundLyricTime(Math.max(start + MIN_LYRIC_DURATION, line.end));
      const text = words.length > 0 ? words.map((w) => w.text).join(' ') : line.text.trim();
      return {
        ...line,
        start,
        end,
        text,
        words,
        hasExplicit: words.some((w) => w.explicit) || isExplicitLyricWord(text),
      };
    })
    .sort((a, b) => a.start - b.start);

  const allWords = sortedLines.flatMap((l) => l.words).sort((a, b) => a.start - b.start);
  return {
    source: base?.source ?? 'edited',
    audioSig: base?.audioSig,
    dbPath: base?.dbPath,
    lines: sortedLines,
    words: allWords,
  };
}

/**
 * Creates a brand-new lyric line at the given timeline start + duration.
 */
export function createLyricLine(
  start: number,
  duration: number,
  text: string,
  id: string
): LyricLine {
  const safeStart = roundLyricTime(start);
  const safeEnd = roundLyricTime(safeStart + Math.max(MIN_LYRIC_DURATION, duration));
  const cleanText = text.trim() || 'New lyric line';
  const tokens = cleanText.split(/\s+/).filter(Boolean);
  const words = distributeWordsAcrossSpan(tokens, safeStart, safeEnd, id);
  return {
    id,
    start: safeStart,
    end: safeEnd,
    text: cleanText,
    words,
    hasExplicit: words.some((w) => w.explicit),
  };
}

/**
 * Moves a lyric line in time, shifting every internal word timestamp by the same delta.
 */
export function moveLyricLine(line: LyricLine, newStart: number): LyricLine {
  const clampedStart = roundLyricTime(Math.max(0, newStart));
  const delta = clampedStart - line.start;
  const duration = Math.max(MIN_LYRIC_DURATION, line.end - line.start);
  const nextEnd = roundLyricTime(clampedStart + duration);
  const words = line.words.map((w) => {
    const ws = roundLyricTime(Math.max(0, w.start + delta));
    const we = roundLyricTime(Math.max(ws + 0.03, w.end + delta));
    return { ...w, start: ws, end: we };
  });
  return {
    ...line,
    start: clampedStart,
    end: nextEnd,
    words,
  };
}

/**
 * Resizes a lyric line's start/end bounds, proportionally scaling all internal word timestamps.
 */
export function resizeLyricLine(
  line: LyricLine,
  newStart: number,
  newEnd: number
): LyricLine {
  const safeStart = roundLyricTime(Math.max(0, newStart));
  const safeEnd = roundLyricTime(Math.max(safeStart + MIN_LYRIC_DURATION, newEnd));
  const oldSpan = Math.max(0.001, line.end - line.start);
  const newSpan = safeEnd - safeStart;
  const scale = newSpan / oldSpan;

  const words = line.words.map((w) => {
    const relS = Math.max(0, w.start - line.start);
    const relE = Math.max(relS + 0.02, w.end - line.start);
    const ws = roundLyricTime(safeStart + relS * scale);
    const we = roundLyricTime(Math.min(safeEnd, Math.max(ws + 0.03, safeStart + relE * scale)));
    return { ...w, start: ws, end: Math.max(ws + 0.03, we) };
  });

  return {
    ...line,
    start: safeStart,
    end: safeEnd,
    words,
  };
}

/**
 * Updates the text of a lyric line while preserving exact word timings when word count matches,
 * or proportionally distributing new words across the line's time span.
 */
export function updateLyricLineText(line: LyricLine, newText: string): LyricLine {
  const cleanText = newText.trim();
  const tokens = cleanText.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return {
      ...line,
      text: '',
      words: [],
      hasExplicit: false,
    };
  }
  let words: LyricWord[];
  if (tokens.length === line.words.length) {
    words = line.words.map((w, i) => ({
      ...w,
      text: tokens[i],
      explicit: isExplicitLyricWord(tokens[i]),
    }));
  } else {
    words = distributeWordsAcrossSpan(tokens, line.start, line.end, line.id);
  }
  return {
    ...line,
    text: tokens.join(' '),
    words,
    hasExplicit: words.some((w) => w.explicit),
  };
}

/**
 * Updates a single word inside a lyric line and keeps line text / bounds / explicit flags in sync.
 */
export function updateLyricWord(
  line: LyricLine,
  wordId: string,
  patch: Partial<Pick<LyricWord, 'text' | 'start' | 'end'>>
): LyricLine {
  const nextWords = line.words
    .map((w) => {
      if (w.id !== wordId) return w;
      const text = patch.text !== undefined ? patch.text.trim() : w.text;
      const start = patch.start !== undefined ? roundLyricTime(Math.max(0, patch.start)) : w.start;
      const end =
        patch.end !== undefined
          ? roundLyricTime(Math.max(start + 0.03, patch.end))
          : roundLyricTime(Math.max(start + 0.03, w.end));
      return {
        ...w,
        text,
        start,
        end,
        explicit: isExplicitLyricWord(text),
      };
    })
    .filter((w) => w.text.length > 0);

  return syncLineBoundsFromWords(line, nextWords);
}

/**
 * Deletes a single word from a lyric line. Returns null if no words remain.
 */
export function deleteLyricWord(line: LyricLine, wordId: string): LyricLine | null {
  const remaining = line.words.filter((w) => w.id !== wordId);
  if (remaining.length === 0) return null;
  return syncLineBoundsFromWords(line, remaining);
}

/**
 * Slides a single word (or ripple-slides it and all following words in the sentence).
 * Keeps parent line bounds synced to its words.
 */
export function moveLyricWord(
  line: LyricLine,
  wordId: string,
  newStart: number,
  options?: { ripple?: boolean; preventOverlap?: boolean }
): LyricLine {
  const words = [...line.words].sort((a, b) => a.start - b.start);
  const idx = words.findIndex((w) => w.id === wordId);
  if (idx < 0) return line;

  const preventOverlap = options?.preventOverlap ?? true;
  const ripple = options?.ripple ?? false;
  const orig = words[idx];
  const dur = Math.max(MIN_WORD_DURATION, orig.end - orig.start);
  const minStart = preventOverlap && idx > 0 ? words[idx - 1].end + WORD_GAP_EPS : 0;

  let nextWords: LyricWord[];
  if (ripple) {
    const clampedStart = roundLyricTime(Math.max(minStart, newStart));
    const delta = clampedStart - orig.start;
    nextWords = words.map((w, i) => {
      if (i < idx) return w;
      const ws = roundLyricTime(Math.max(0, w.start + delta));
      const wDur = Math.max(MIN_WORD_DURATION, w.end - w.start);
      return { ...w, start: ws, end: roundLyricTime(ws + wDur) };
    });
  } else {
    const maxStart =
      preventOverlap && idx < words.length - 1
        ? Math.max(minStart, words[idx + 1].start - dur - WORD_GAP_EPS)
        : Infinity;
    const clampedStart = roundLyricTime(Math.min(maxStart, Math.max(minStart, newStart)));
    nextWords = words.map((w, i) =>
      i === idx
        ? { ...w, start: clampedStart, end: roundLyricTime(clampedStart + dur) }
        : w
    );
  }

  return syncLineBoundsFromWords(line, nextWords);
}

/**
 * Slides a selected subset of words inside a sentence together by deltaSec,
 * clamping against unselected neighboring words and timeline start (0s).
 */
export function moveLyricWordsGroup(
  line: LyricLine,
  wordIds: Set<string>,
  deltaSec: number
): LyricLine {
  const words = [...line.words].sort((a, b) => a.start - b.start);
  let minDelta = -Infinity;
  let maxDelta = Infinity;
  let hasSelected = false;

  for (let i = 0; i < words.length; i++) {
    if (!wordIds.has(words[i].id)) continue;
    hasSelected = true;
    minDelta = Math.max(minDelta, -words[i].start);
    if (i > 0 && !wordIds.has(words[i - 1].id)) {
      minDelta = Math.max(minDelta, words[i - 1].end + WORD_GAP_EPS - words[i].start);
    }
    if (i < words.length - 1 && !wordIds.has(words[i + 1].id)) {
      maxDelta = Math.min(maxDelta, words[i + 1].start - WORD_GAP_EPS - words[i].end);
    }
  }

  if (!hasSelected || Math.abs(deltaSec) < 0.0001) return line;
  const low = Math.min(0, minDelta);
  const high = Math.max(0, maxDelta);
  const applied = Math.min(high, Math.max(low, deltaSec));

  const nextWords = words.map((w) => {
    if (!wordIds.has(w.id)) return w;
    const dur = Math.max(MIN_WORD_DURATION, w.end - w.start);
    const ws = roundLyricTime(Math.max(0, w.start + applied));
    return { ...w, start: ws, end: roundLyricTime(ws + dur) };
  });

  return syncLineBoundsFromWords(line, nextWords);
}

/**
 * Resizes a single word's start/end bounds, clamping against neighboring words
 * and syncing parent sentence bounds.
 */
export function resizeLyricWord(
  line: LyricLine,
  wordId: string,
  newStart: number,
  newEnd: number,
  options?: { preventOverlap?: boolean }
): LyricLine {
  const words = [...line.words].sort((a, b) => a.start - b.start);
  const idx = words.findIndex((w) => w.id === wordId);
  if (idx < 0) return line;

  const preventOverlap = options?.preventOverlap ?? true;
  const minBound = preventOverlap && idx > 0 ? words[idx - 1].end + WORD_GAP_EPS : 0;
  const maxBound =
    preventOverlap && idx < words.length - 1 ? words[idx + 1].start - WORD_GAP_EPS : Infinity;

  if (maxBound < minBound + MIN_WORD_DURATION) {
    return line;
  }

  const safeStart = roundLyricTime(
    Math.max(minBound, Math.min(newStart, maxBound - MIN_WORD_DURATION))
  );
  const safeEnd = roundLyricTime(
    Math.min(maxBound, Math.max(newEnd, safeStart + MIN_WORD_DURATION))
  );

  const nextWords = words.map((w, i) =>
    i === idx ? { ...w, start: safeStart, end: safeEnd } : w
  );
  return syncLineBoundsFromWords(line, nextWords);
}

/**
 * Splits a lyric sentence cleanly into two sentences immediately before `wordIndex`.
 * Preserves exact timestamps on every word.
 */
export function splitLyricLineAtWord(
  line: LyricLine,
  wordIndex: number,
  newLineId: string
): [LyricLine, LyricLine] | null {
  const sortedWords = [...line.words].sort((a, b) => a.start - b.start);
  if (wordIndex < 1 || wordIndex >= sortedWords.length) {
    return null;
  }
  const leftWords = sortedWords.slice(0, wordIndex);
  const rightWords = sortedWords.slice(wordIndex).map((w, idx) => ({
    ...w,
    id: `${newLineId}_w${idx}`,
  }));

  const leftLine = syncLineBoundsFromWords(line, leftWords);
  const rightLine = syncLineBoundsFromWords(
    {
      id: newLineId,
      start: rightWords[0].start,
      end: rightWords[rightWords.length - 1].end,
      words: rightWords,
      text: '',
    },
    rightWords
  );
  return [leftLine, rightLine];
}

/**
 * Splits a lyric line into two lines at splitTime (between words nearest splitTime).
 */
export function splitLyricLineAt(
  line: LyricLine,
  splitTime: number,
  newLineId: string
): [LyricLine, LyricLine] | null {
  if (splitTime <= line.start + 0.05 || splitTime >= line.end - 0.05) {
    return null;
  }
  const words = line.words;
  if (words.length < 2) {
    // Split single-word / raw line by time into two halves
    const first: LyricLine = {
      ...line,
      end: roundLyricTime(splitTime),
      words: words.map((w) => ({ ...w, end: roundLyricTime(Math.min(w.end, splitTime)) })),
    };
    const second = createLyricLine(splitTime, line.end - splitTime, line.text, newLineId);
    return [first, second];
  }

  // Find first word whose midpoint is >= splitTime (clamped to 1..words.length-1)
  let splitIdx = words.findIndex((w) => (w.start + w.end) / 2 >= splitTime);
  if (splitIdx <= 0) splitIdx = 1;
  if (splitIdx >= words.length) splitIdx = words.length - 1;

  return splitLyricLineAtWord(line, splitIdx, newLineId);
}

/**
 * Explodes a multi-word lyric sentence into standalone 1-word lyric clips so every
 * word can be moved independently anywhere on the timeline.
 */
export function explodeLyricLineToWords(
  line: LyricLine,
  createId: () => string
): LyricLine[] {
  const sortedWords = [...line.words].sort((a, b) => a.start - b.start);
  if (sortedWords.length <= 1) return [line];
  return sortedWords.map((w, idx) => {
    const id = idx === 0 ? line.id : createId();
    const start = roundLyricTime(Math.max(0, w.start));
    const end = roundLyricTime(Math.max(start + MIN_LYRIC_DURATION, w.end));
    return {
      id,
      start,
      end,
      text: w.text,
      words: [{ ...w, id: `${id}_w0` }],
      hasExplicit: Boolean(w.explicit),
    };
  });
}

/**
 * Merges two lyric sentences into one while preserving every word's exact timestamp.
 */
export function mergeLyricLines(first: LyricLine, second: LyricLine): LyricLine {
  const [a, b] = first.start <= second.start ? [first, second] : [second, first];
  const combined = [...a.words, ...b.words]
    .sort((x, y) => x.start - y.start)
    .map((w, idx) => ({ ...w, id: `${a.id}_w${idx}` }));
  return syncLineBoundsFromWords(a, combined);
}

/**
 * Resets word timestamps inside a sentence using character-weighted even distribution
 * across the sentence's current [start, end] span.
 */
export function redistributeLineWords(line: LyricLine): LyricLine {
  const tokens =
    line.words.length > 0
      ? line.words.map((w) => w.text)
      : line.text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return line;
  const words = distributeWordsAcrossSpan(tokens, line.start, line.end, line.id);
  return syncLineBoundsFromWords(line, words);
}

/**
 * Live Tap-to-Sync helper: stamps `wordIndex` start at `tapTime`, closes the
 * preceding word cleanly just before `tapTime`, and nudges any colliding subsequent
 * untapped words forward so timeline pills stay ordered while tapping.
 */
export function stampLyricWordTap(
  line: LyricLine,
  wordIndex: number,
  tapTime: number
): LyricLine {
  const words = [...line.words].sort((a, b) => a.start - b.start).map((w) => ({ ...w }));
  if (wordIndex < 0 || wordIndex >= words.length) return line;

  const safeTap = roundLyricTime(Math.max(0, tapTime));
  let curStart = safeTap;
  if (wordIndex > 0) {
    const prev = words[wordIndex - 1];
    const minCurStart = roundLyricTime(prev.start + MIN_WORD_DURATION + WORD_GAP_EPS);
    curStart = Math.max(curStart, minCurStart);
    const prevEnd = roundLyricTime(
      Math.max(prev.start + MIN_WORD_DURATION, Math.min(prev.end > curStart - 0.02 ? curStart - 0.02 : curStart - 0.02, curStart - WORD_GAP_EPS))
    );
    words[wordIndex - 1] = { ...prev, end: prevEnd };
  }

  const origDur = Math.max(0.25, words[wordIndex].end - words[wordIndex].start);
  const curEnd = roundLyricTime(curStart + origDur);
  words[wordIndex] = { ...words[wordIndex], start: curStart, end: curEnd };

  for (let i = wordIndex + 1; i < words.length; i++) {
    const prev = words[i - 1];
    if (words[i].start < prev.end + 0.02) {
      const dur = Math.max(MIN_WORD_DURATION, words[i].end - words[i].start);
      const nextStart = roundLyricTime(prev.end + 0.02);
      words[i] = { ...words[i], start: nextStart, end: roundLyricTime(nextStart + dur) };
    }
  }

  return syncLineBoundsFromWords(line, words);
}

/**
 * Shifts every lyric line & word globally by deltaSec (e.g. aligning lyrics to a remix intro).
 */
export function shiftAllLyrics(
  lyrics: TrackLyricsData,
  deltaSec: number
): TrackLyricsData {
  const movedLines = lyrics.lines.map((line) => moveLyricLine(line, line.start + deltaSec));
  return rebuildLyricsData(lyrics, movedLines);
}

function formatLrcTimestamp(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSecs = Math.floor(rem);
  const hundredths = Math.round((rem - wholeSecs) * 100);
  const carry = hundredths >= 100 ? 1 : 0;
  const adjSecs = wholeSecs + carry;
  const adjMins = mins + Math.floor(adjSecs / 60);
  const finalSecs = adjSecs % 60;
  const finalCenti = hundredths % 100;
  return `${String(adjMins).padStart(2, '0')}:${String(finalSecs).padStart(2, '0')}.${String(finalCenti).padStart(2, '0')}`;
}

/**
 * Serializes TrackLyricsData into a clean VirtualDJ-compatible standard `.lrc` file.
 * Emits blank `[mm:ss.xx]` clear-screen markers after gaps so exact line durations round-trip.
 */
export function serializeLyricsToLrc(
  lyrics: TrackLyricsData,
  meta?: { title?: string; artist?: string }
): string {
  const out: string[] = [];
  if (meta?.title) out.push(`[ti:${meta.title}]`);
  if (meta?.artist) out.push(`[ar:${meta.artist}]`);
  out.push('[by:Blood Soup]');

  const sorted = [...lyrics.lines].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i++) {
    const line = sorted[i];
    const cleanText = line.text.replace(/[\r\n]+/g, ' ').trim();
    if (!cleanText) continue;
    out.push(`[${formatLrcTimestamp(line.start)}] ${cleanText}`);

    const next = sorted[i + 1];
    // Add an empty clear-screen timestamp when there's a gap or on the final line
    if (!next || next.start - line.end > 0.35) {
      out.push(`[${formatLrcTimestamp(line.end)}]`);
    }
  }

  return `${out.join('\n')}\n`;
}

/**
 * Serializes TrackLyricsData into VirtualDJ's exact native `extra.db` `lyrics.xml` format:
 *   #CUSTOM
 *   [14.95-15.15] I
 *   [15.21-15.33] had
 *   [15.41-15.81] visions,
 *
 * The `#CUSTOM` header matches VirtualDJ's own Lyrics Editor so VirtualDJ treats these
 * lyrics as user-edited and will not overwrite them with cloud/AI lyrics.
 */
export function serializeLyricsToVdjWords(lyrics: TrackLyricsData): string {
  const sortedLines = [...lyrics.lines].sort((a, b) => a.start - b.start);
  const rows: string[] = [];

  for (const line of sortedLines) {
    if (line.words.length > 0) {
      const sortedWords = [...line.words].sort((a, b) => a.start - b.start);
      for (const w of sortedWords) {
        const clean = w.text.replace(/[\r\n]+/g, ' ').trim();
        if (!clean) continue;
        const start = Math.max(0, w.start);
        const end = Math.max(start + 0.02, w.end);
        rows.push(`[${start.toFixed(2)}-${end.toFixed(2)}] ${clean}`);
      }
    } else {
      const cleanLine = line.text.replace(/[\r\n]+/g, ' ').trim();
      if (!cleanLine) continue;
      const start = Math.max(0, line.start);
      const end = Math.max(start + 0.05, line.end);
      rows.push(`[${start.toFixed(2)}-${end.toFixed(2)}] ${cleanLine}`);
    }
  }

  return rows.length > 0 ? `#CUSTOM\n${rows.join('\n')}\n` : '';
}

export interface ActiveLyricState {
  lineIndex: number;
  line: LyricLine | null;
  nextLine: LyricLine | null;
  activeWordIndex: number;
  /** 0..1 elapsed progress across the currently active word */
  wordProgress: number;
}

/**
 * Finds the active lyric line + active word index + fill progress at the given timeline position.
 */
export function findActiveLyricAtTime(
  lyrics: TrackLyricsData | null | undefined,
  time: number
): ActiveLyricState {
  if (!lyrics || lyrics.lines.length === 0) {
    return { lineIndex: -1, line: null, nextLine: null, activeWordIndex: -1, wordProgress: 0 };
  }

  const lines = lyrics.lines;
  // Look for a line currently playing (with a gentle 0.35s hold tail for smooth visual reading)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1] ?? null;
    const holdEnd = next ? Math.min(line.end + 0.45, next.start - 0.02) : line.end + 0.8;
    if (time >= line.start - 0.12 && time <= holdEnd) {
      let activeWordIndex = -1;
      for (let w = 0; w < line.words.length; w++) {
        if (time >= line.words[w].start - 0.03) {
          activeWordIndex = w;
        }
      }
      let wordProgress = 0;
      if (activeWordIndex >= 0) {
        const aw = line.words[activeWordIndex];
        const span = Math.max(MIN_WORD_DURATION, aw.end - aw.start);
        wordProgress = Math.max(0, Math.min(1, (time - aw.start) / span));
      }
      return { lineIndex: i, line, nextLine: next, activeWordIndex, wordProgress };
    }
  }

  // Between lines (instrumental gap): show upcoming line if it starts within 4 seconds
  const upcomingIdx = lines.findIndex((l) => l.start > time);
  if (upcomingIdx >= 0 && lines[upcomingIdx].start - time <= 4.0) {
    return {
      lineIndex: -1,
      line: null,
      nextLine: lines[upcomingIdx],
      activeWordIndex: -1,
      wordProgress: 0,
    };
  }

  return { lineIndex: -1, line: null, nextLine: null, activeWordIndex: -1, wordProgress: 0 };
}

/**
 * Globally shifts lyrics so the earliest lyric line begins at `targetTime` (e.g., playhead).
 */
export function alignFirstLyricLineToTime(
  lyrics: TrackLyricsData,
  targetTime: number
): TrackLyricsData {
  if (lyrics.lines.length === 0) return lyrics;
  const earliest = Math.min(...lyrics.lines.map((l) => l.start));
  const delta = Math.max(0, targetTime) - earliest;
  return shiftAllLyrics(lyrics, delta);
}

/**
 * Distributes plain unsynced lyric lines evenly across a track's duration as an editable starting point.
 */
export function parsePlainLyricsToLines(
  plainText: string,
  totalDuration: number
): TrackLyricsData {
  const rawLines = plainText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^\[[^\]]+\]$/.test(l));
  if (rawLines.length === 0) {
    return { source: 'online', words: [], lines: [] };
  }
  const safeDur = Math.max(rawLines.length * 2.5, totalDuration > 10 ? totalDuration * 0.88 : rawLines.length * 3.5);
  const startOffset = totalDuration > 20 ? Math.min(8, totalDuration * 0.05) : 0;
  const slot = Math.max(1.2, (safeDur - startOffset) / rawLines.length);
  const lines = rawLines.map((text, idx) =>
    createLyricLine(
      startOffset + idx * slot,
      Math.max(0.8, slot * 0.86),
      text,
      `pl_${idx}`
    )
  );
  return rebuildLyricsData({ source: 'online', words: [], lines }, lines);
}
