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
      if (Number.isFinite(mins) && Number.isFinite(secs) && text) {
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

  // Case B: Standard .lrc line-level lyrics fallback
  if (lrcTimedLines.length > 0) {
    lrcTimedLines.sort((a, b) => a.start - b.start);
    const lines: LyricLine[] = [];
    const fallbackWords: LyricWord[] = [];

    for (let i = 0; i < lrcTimedLines.length; i++) {
      const cur = lrcTimedLines[i];
      const next = lrcTimedLines[i + 1];
      const end = next ? Math.max(cur.start + 0.5, Math.min(cur.start + 6, next.start - 0.05)) : cur.start + 4;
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
        id: `ll_${i}`,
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

export interface ActiveLyricState {
  lineIndex: number;
  line: LyricLine | null;
  nextLine: LyricLine | null;
  activeWordIndex: number;
}

/**
 * Finds the active lyric line + active word index at the given timeline position.
 */
export function findActiveLyricAtTime(
  lyrics: TrackLyricsData | null | undefined,
  time: number
): ActiveLyricState {
  if (!lyrics || lyrics.lines.length === 0) {
    return { lineIndex: -1, line: null, nextLine: null, activeWordIndex: -1 };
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
        if (time >= line.words[w].start - 0.04) {
          activeWordIndex = w;
        }
      }
      return { lineIndex: i, line, nextLine: next, activeWordIndex };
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
    };
  }

  return { lineIndex: -1, line: null, nextLine: null, activeWordIndex: -1 };
}
