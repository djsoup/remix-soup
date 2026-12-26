import { describe, expect, it } from 'vitest';
import {
  alignFirstLyricLineToTime,
  parsePlainLyricsToLines,
  parseVdjLyricsText,
  serializeLyricsToVdjWords,
} from './lyrics';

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
});
