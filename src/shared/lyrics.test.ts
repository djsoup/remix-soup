import { describe, expect, it } from 'vitest';
import {
  alignFirstLyricLineToTime,
  deleteLyricWord,
  explodeLyricLineToWords,
  findActiveLyricAtTime,
  mergeLyricLines,
  moveLyricWord,
  moveLyricWordsGroup,
  parsePlainLyricsToLines,
  parseVdjLyricsText,
  redistributeLineWords,
  resizeLyricWord,
  serializeLyricsToVdjWords,
  splitLyricLineAtWord,
  stampLyricWordTap,
  updateLyricWord,
} from './lyrics';
import {
  normalizeMarqueeSelection,
  selectionItemKey,
  toggleSelectionItem,
} from './selection';

describe('lyrics helpers', () => {
  it('parses VirtualDJ #CUSTOM word lines and round-trips cleanly', () => {
    const raw = '#CUSTOM\n[10.00-10.40] Turn\n[10.45-10.80] up\n[10.85-11.30] now!\n';
    const parsed = parseVdjLyricsText(raw);
    expect(parsed.words).toHaveLength(3);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0].text).toBe('Turn up now!');

    const serialized = serializeLyricsToVdjWords({
      source: 'edited',
      words: parsed.words,
      lines: parsed.lines,
    });
    expect(serialized).toContain('#CUSTOM');
    expect(serialized).toContain('[10.00-10.40] Turn');
    expect(serialized).toContain('[10.85-11.30] now!');
  });

  it('parses LRCLIB synced .lrc format into timed words and lines', () => {
    const lrc = '[00:12.00] First line here\n[00:15.50] Second line\n';
    const parsed = parseVdjLyricsText(lrc);
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].start).toBeCloseTo(12, 2);
    expect(parsed.lines[1].start).toBeCloseTo(15.5, 2);
    expect(parsed.words.length).toBeGreaterThanOrEqual(5);
  });

  it('aligns first lyric line to playhead with global shift', () => {
    const parsed = parseVdjLyricsText('[00:05.00] Hello world\n[00:09.00] Second line\n');
    const aligned = alignFirstLyricLineToTime(
      { source: 'online', words: parsed.words, lines: parsed.lines },
      21.0
    );
    expect(aligned.lines[0].start).toBeCloseTo(21.0, 2);
    expect(aligned.lines[1].start).toBeCloseTo(25.0, 2);
    expect(aligned.words[0].start).toBeCloseTo(21.0, 2);
  });

  it('distributes plain unsynced lyrics across song duration', () => {
    const data = parsePlainLyricsToLines('Line one\nLine two\n\n[Chorus]\nLine three', 120);
    expect(data.lines).toHaveLength(3);
    expect(data.lines[0].text).toBe('Line one');
    expect(data.lines[2].text).toBe('Line three');
    expect(data.lines[1].start).toBeGreaterThan(data.lines[0].start);
    expect(data.lines[2].start).toBeGreaterThan(data.lines[1].start);
  });

  it('slides single words with overlap clamping, ripple-slides sentences, and tightens bounds', () => {
    const parsed = parseVdjLyricsText(
      '[10.00-10.30] One\n[10.50-10.80] two\n[11.20-11.50] three\n'
    );
    const line = parsed.lines[0];

    // Single slide clamps before next word (11.20 - 0.30 - 0.01 = 10.89)
    const clamped = moveLyricWord(line, line.words[1].id, 12.0);
    expect(clamped.words[1].start).toBeCloseTo(10.89, 2);
    expect(clamped.words[2].start).toBeCloseTo(11.2, 2);

    // Ripple slide moves the dragged word and following words together
    const rippled = moveLyricWord(line, line.words[1].id, 11.0, { ripple: true });
    expect(rippled.words[0].start).toBeCloseTo(10.0, 2);
    expect(rippled.words[1].start).toBeCloseTo(11.0, 2);
    expect(rippled.words[2].start).toBeCloseTo(11.7, 2);
    expect(rippled.end).toBeCloseTo(12.0, 2);

    // updateLyricWord tightens outer line bounds when first/last words move inward
    const tightenedStart = updateLyricWord(line, line.words[0].id, {
      start: 10.2,
      end: 10.4,
    });
    expect(tightenedStart.start).toBeCloseTo(10.2, 2);
    const tightenedEnd = updateLyricWord(tightenedStart, tightenedStart.words[2].id, {
      start: 11.0,
      end: 11.25,
    });
    expect(tightenedEnd.end).toBeCloseTo(11.25, 2);
  });

  it('slides a marquee subset of words within a sentence without crossing unselected neighbors', () => {
    const parsed = parseVdjLyricsText(
      '[10.00-10.20] A\n[10.40-10.60] B\n[10.80-11.00] C\n[11.30-11.50] D\n'
    );
    const line = parsed.lines[0];
    const group = new Set([line.words[1].id, line.words[2].id]);
    const shifted = moveLyricWordsGroup(line, group, 0.5);
    // C ends at 11.00, D starts at 11.30 -> max delta = 0.29
    expect(shifted.words[0].start).toBeCloseTo(10.0, 2);
    expect(shifted.words[1].start).toBeCloseTo(10.69, 2);
    expect(shifted.words[2].start).toBeCloseTo(11.09, 2);
    expect(shifted.words[3].start).toBeCloseTo(11.3, 2);
  });

  it('resizes words with neighbor clamping and deletes single words cleanly', () => {
    const parsed = parseVdjLyricsText('[10.00-10.30] Hold\n[10.60-10.90] me\n');
    const line = parsed.lines[0];
    const resized = resizeLyricWord(line, line.words[0].id, 9.8, 10.9);
    expect(resized.words[0].start).toBeCloseTo(9.8, 2);
    expect(resized.words[0].end).toBeCloseTo(10.59, 2);
    expect(resized.start).toBeCloseTo(9.8, 2);

    const afterDel = deleteLyricWord(resized, resized.words[0].id);
    expect(afterDel).not.toBeNull();
    expect(afterDel!.text).toBe('me');
    expect(deleteLyricWord(afterDel!, afterDel!.words[0].id)).toBeNull();
  });

  it('splits at word boundary, explodes to words, merges sentences, and redistributes evenly', () => {
    const parsed = parseVdjLyricsText(
      '[5.00-5.20] Feel\n[5.30-5.50] the\n[5.80-6.20] bass\n[6.30-6.70] drop\n'
    );
    const line = parsed.lines[0];
    const split = splitLyricLineAtWord(line, 2, 'll_split');
    expect(split).not.toBeNull();
    expect(split![0].text).toBe('Feel the');
    expect(split![1].text).toBe('bass drop');
    expect(split![1].words[0].start).toBeCloseTo(5.8, 2);

    const merged = mergeLyricLines(split![1], split![0]);
    expect(merged.text).toBe('Feel the bass drop');
    expect(merged.words).toHaveLength(4);
    expect(merged.words[2].start).toBeCloseTo(5.8, 2);

    let seq = 0;
    const exploded = explodeLyricLineToWords(line, () => `exp_${seq++}`);
    expect(exploded).toHaveLength(4);
    expect(exploded.map((l) => l.text)).toEqual(['Feel', 'the', 'bass', 'drop']);

    const even = redistributeLineWords(line);
    expect(even.words).toHaveLength(4);
    expect(even.words[0].start).toBeCloseTo(line.start, 2);
    expect(even.words[3].end).toBeCloseTo(line.end, 2);
  });

  it('stamps sequential Tap-Sync word times and round-trips to VirtualDJ format', () => {
    const parsed = parseVdjLyricsText('[20.00-20.30] We\n[20.40-20.70] go\n[20.80-21.10] hard\n');
    let line = parsed.lines[0];
    line = stampLyricWordTap(line, 0, 22.0);
    line = stampLyricWordTap(line, 1, 22.45);
    line = stampLyricWordTap(line, 2, 22.9);

    expect(line.words[0].start).toBeCloseTo(22.0, 2);
    expect(line.words[0].end).toBeCloseTo(22.43, 2);
    expect(line.words[1].start).toBeCloseTo(22.45, 2);
    expect(line.words[2].start).toBeCloseTo(22.9, 2);

    const out = serializeLyricsToVdjWords({
      source: 'edited',
      lines: [line],
      words: line.words,
    });
    expect(out).toContain('[22.00-22.43] We');
    expect(out).toContain('[22.45-22.88] go');
  });

  it('computes karaoke wordProgress accurately', () => {
    const parsed = parseVdjLyricsText('[10.00-11.00] Shine\n[11.20-12.00] bright\n');
    const data = { source: 'edited' as const, words: parsed.words, lines: parsed.lines };
    const mid = findActiveLyricAtTime(data, 10.5);
    expect(mid.activeWordIndex).toBe(0);
    expect(mid.wordProgress).toBeCloseTo(0.5, 2);
    const gap = findActiveLyricAtTime(data, 20.0);
    expect(gap.wordProgress).toBe(0);
  });
});

describe('selection helpers', () => {
  it('deduplicates marquee hits and drops child words when parent lyric line is selected', () => {
    const normalized = normalizeMarqueeSelection([
      { kind: 'lyric', id: 'l1' },
      { kind: 'lyric', id: 'l1', wordId: 'l1_w0' },
      { kind: 'lyric', id: 'l2', wordId: 'l2_w1' },
      { kind: 'video', id: 'v1' },
      { kind: 'video', id: 'v1' },
    ]);
    expect(normalized.map(selectionItemKey)).toEqual([
      'lyric:l1',
      'lyric:l2:l2_w1',
      'video:v1',
    ]);
  });

  it('toggles individual items cleanly', () => {
    const first = toggleSelectionItem([], { kind: 'lyric', id: 'l1', wordId: 'w1' });
    expect(first).toHaveLength(1);
    const second = toggleSelectionItem(first, { kind: 'lyric', id: 'l1', wordId: 'w2' });
    expect(second).toHaveLength(2);
    const removed = toggleSelectionItem(second, { kind: 'lyric', id: 'l1', wordId: 'w1' });
    expect(removed.map(selectionItemKey)).toEqual(['lyric:l1:w2']);
  });
});
