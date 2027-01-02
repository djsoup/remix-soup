import { describe, expect, it } from 'vitest';
import {
  buildDbiXmlForSave,
  computeNextVersionedPath,
  formatVdjNumber,
  parseVdjEditXml,
  remapPoiPositionForAudioEdits,
  removeCueFromDbi,
  serializeVdjEditXml,
  stripHotCuesAndRemixPoisFromDbi,
  stripHotCuesOnlyFromDbi,
  unmapPoiPositionFromAudioEdits,
} from './vdjedit';
import {
  formatVdjSliderDisplay,
  getAllVideoFxPresets,
  getDefaultSlidersForPreset,
  getVideoFxPreset,
  matchPresetFromVdjName,
  registerInstalledVideoFxPlugins,
} from './videoFx';
import {
  detectSongMapsFromWaveform,
  getSongMapPreset,
  hexToVdjArgb,
  parseVdjExtraDbSongMap,
  parseVdjScanSongMap,
  serializeVdjScanSongMap,
  songMapKindToVdjCode,
  vdjArgbToHex,
  vdjCodeToSongMapKind,
} from './songMaps';
import {
  createLyricLine,
  findActiveLyricAtTime,
  isExplicitLyricWord,
  moveLyricLine,
  parseVdjLyricsText,
  rebuildLyricsData,
  resizeLyricLine,
  serializeLyricsToLrc,
  serializeLyricsToVdjWords,
  shiftAllLyrics,
  splitLyricLineAt,
  updateLyricLineText,
  updateLyricWord,
} from './lyrics';

const SAMPLE_AUDIO_EDIT = `<?xml version="1.0" encoding="UTF-8"?>
<edit source="D:\\Pop\\Kehlani &amp; Justin Bieber - Up All Night.mp3" sourcesize="7687214">
\t<audio>
\t\t<cut pos="16.800432" length="64.800003" />
\t\t<mutevocal pos="112.800435" length="2.40" />
\t\t<loop pos="120.0" length="4.566168" loop="3" />
\t\t<reverse pos="130.5" length="1.25" />
\t</audio>
\t<dbi FilePath="D:\\Pop\\Up All Night.vdjedit" FileSize="313" Flag="318767104">
\t\t<Tags Author="Justin Bieber" Title="Up All Night" Genre="Pop" Bpm="0.60" Key="Cm" Flag="2" />
\t\t<Infos SongLength="69.6480" />
\t\t<Scan Version="801" Bpm="0.60" Phase="0.022023" Volume="1.51" Key="G#" />
\t\t<Poi Name="Start" Pos="0.022021" Num="1" Type="cue" />
\t\t<Poi Pos="0.022023" Type="beatgrid" />
\t</dbi>
</edit>`;

const SAMPLE_VIDEO_EDIT = `<?xml version="1.0" encoding="UTF-8"?>
<edit source="D:\\Selena - Bidi Bidi Bom Bom.mp3" sourcesize="7319342">
\t<video>
\t\t<video pos="0.0" length="5.333336" source="D:\\Selena - Bidi Bidi Bom Bom.mp4" sourcesize="92518439" sourcepos="0.007374" sourcelen="5.337599" mode="stretch" />
\t\t<video pos="16.000008" length="4.119636" source="D:\\Selena - Bidi Bidi Bom Bom.mp4" sourcesize="92518439" sourcepos="1.341523" />
\t</video>
</edit>`;

describe('vdjedit XML parser & serializer', () => {
  it('formats numbers according to VirtualDJ conventions', () => {
    expect(formatVdjNumber(0)).toBe('0.0');
    expect(formatVdjNumber(4.5)).toBe('4.5');
    expect(formatVdjNumber(4.7557369)).toBe('4.755737');
  });

  it('parses Track Cleaner audio edits, XML entities, and <dbi> metadata', () => {
    const doc = parseVdjEditXml(SAMPLE_AUDIO_EDIT);
    expect(doc.source).toBe('D:\\Pop\\Kehlani & Justin Bieber - Up All Night.mp3');
    expect(doc.sourcesize).toBe(7687214);
    expect(doc.audioEdits).toHaveLength(4);
    expect(doc.audioEdits[0]).toMatchObject({ kind: 'cut', pos: 16.800432, length: 64.800003 });
    expect(doc.audioEdits[1]).toMatchObject({ kind: 'mutevocal', pos: 112.800435, length: 2.4 });
    expect(doc.audioEdits[2]).toMatchObject({ kind: 'loop', pos: 120, length: 4.566168, loop: 3 });
    expect(doc.audioEdits[3]).toMatchObject({ kind: 'reverse', pos: 130.5, length: 1.25 });

    expect(doc.meta.author).toBe('Justin Bieber');
    expect(doc.meta.title).toBe('Up All Night');
    expect(doc.meta.beatDuration).toBeCloseTo(0.6);
    expect(doc.meta.bpm).toBeCloseTo(100);
    expect(doc.meta.beatgridPos).toBeCloseTo(0.022023);
    expect(doc.meta.cues.length).toBe(2);
    expect(doc.rawDbiXml).toContain('<dbi FilePath=');
  });

  it('parses stretched and normal <video> clips accurately', () => {
    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    expect(doc.videoClips).toHaveLength(2);
    expect(doc.videoClips[0]).toMatchObject({
      pos: 0,
      length: 5.333336,
      source: 'D:\\Selena - Bidi Bidi Bom Bom.mp4',
      sourcesize: 92518439,
      sourcepos: 0.007374,
      sourcelen: 5.337599,
      mode: 'stretch',
    });
    expect(doc.videoClips[1]).toMatchObject({
      pos: 16.000008,
      length: 4.119636,
      sourcepos: 1.341523,
      mode: 'normal',
    });
    expect(doc.videoClips[1].sourcelen).toBeUndefined();
  });

  it('round-trips audio, video, entities, and <dbi> cleanly', () => {
    const doc1 = parseVdjEditXml(SAMPLE_AUDIO_EDIT);
    const xml1 = serializeVdjEditXml(doc1);
    expect(xml1).toContain('Kehlani &amp; Justin Bieber');
    expect(xml1).toContain('<loop pos="120.0" length="4.566168" loop="3" />');
    expect(xml1).toContain('<dbi FilePath="D:\\Pop\\Up All Night.vdjedit"');
    expect(xml1).not.toContain('<video>');

    const reparsed1 = parseVdjEditXml(xml1);
    expect(reparsed1.audioEdits.length).toBe(4);
    expect(reparsed1.source).toBe(doc1.source);

    const doc2 = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    const xml2 = serializeVdjEditXml(doc2);
    expect(xml2).toContain('mode="stretch"');
    expect(xml2).not.toContain('<audio>');
    const reparsed2 = parseVdjEditXml(xml2);
    expect(reparsed2.videoClips[0].mode).toBe('stretch');
    expect(reparsed2.videoClips[1].mode).toBe('normal');
  });

  it('flattens multi-layer video into pure VDJ XML while preserving layers in comment', () => {
    const base = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    base.videoLayerCount = 2;
    base.videoClips = [
      {
        id: 'v_base',
        layer: 0,
        pos: 0,
        length: 20,
        source: 'D:\\Original.mp4',
        sourcesize: 90000,
        sourcepos: 5,
        mode: 'normal',
      },
      {
        id: 'v_top',
        layer: 1,
        pos: 8,
        length: 4,
        source: 'D:\\AltAngle.mp4',
        sourcesize: 50000,
        sourcepos: 1,
        mode: 'normal',
      },
    ];

    const xml = serializeVdjEditXml(base);
    // VirtualDJ sees 3 non-overlapping flattened <video> tags
    const videoTagMatches = xml.match(/<video pos="/g) ?? [];
    expect(videoTagMatches).toHaveLength(3);
    expect(xml).toContain('<!-- vdj-nle-layers:');

    // Re-opening in VDJ NLE restores both original layered clips intact
    const restored = parseVdjEditXml(xml);
    expect(restored.videoLayerCount).toBe(2);
    expect(restored.videoClips).toHaveLength(2);
    expect(restored.videoClips.find((c) => c.layer === 1)?.source).toBe('D:\\AltAngle.mp4');
  });

  it('copies original song <Song> metadata and remaps <Poi> hot cues into <dbi> on save', () => {
    const origSongXml = `<Song FilePath="D:\\Music\\Track.mp3" FileSize="7319342" Flag="16">
\t<Tags Author="Selena" Title="Bidi Bidi Bom Bom" Genre="Latin" Year="1994" Flag="1" />
\t<Infos SongLength="180.0" Bitrate="320" Cover="1" />
\t<Comment>#Classic</Comment>
\t<Scan Version="801" Bpm="0.666667" Key="A#" />
\t<Poi Name="Intro" Pos="1.0" Num="1" Type="cue" />
\t<Poi Name="CutMe" Pos="20.0" Num="2" Type="cue" />
\t<Poi Name="Chorus" Pos="60.0" Num="3" Type="cue" />
</Song>`;

    // Remap with a 20s cut [15..35]
    expect(
      remapPoiPositionForAudioEdits(20, [{ id: 'c1', kind: 'cut', pos: 15, length: 20 }])
    ).toBeNull();
    expect(
      remapPoiPositionForAudioEdits(60, [{ id: 'c1', kind: 'cut', pos: 15, length: 20 }])
    ).toBeCloseTo(40);

    const { dbiXml, poiCount } = buildDbiXmlForSave({
      sourceSongOrDbiXml: origSongXml,
      targetVdjEditPath: 'D:\\Music\\Track (Video Edit).vdjedit',
      hasVideoClips: true,
      audioEdits: [{ id: 'c1', kind: 'cut', pos: 15, length: 20 }],
      remapPoisFromOriginal: true,
      sourceDuration: 180,
    });

    expect(dbiXml).toContain('<dbi FilePath="D:\\Music\\Track (Video Edit).vdjedit"');
    expect(dbiXml).toContain('Flag="80"'); // 16 | 64 (video flag)
    expect(dbiXml).toContain('Author="Selena"');
    expect(dbiXml).toContain('<Comment>#Classic</Comment>');
    expect(dbiXml).toContain('SongLength="160.0"');
    expect(dbiXml).toContain('Name="Intro" Pos="1.0"');
    expect(dbiXml).not.toContain('Name="CutMe"');
    expect(dbiXml).toContain('Name="Chorus" Pos="40.0"');
    expect(poiCount).toBe(2);
  });

  it('exports and round-trips Colorize and Negative Video FX Action POIs without duplicates', () => {
    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.videoFxClips = [
      {
        id: 'fx1',
        preset: 'colorize',
        vdjName: 'colorize',
        label: 'Colorize',
        pos: 4.0,
        length: 8.0,
        syntax: 'effect_active',
        sliderValue: 65,
      },
      {
        id: 'fx2',
        preset: 'negative',
        vdjName: 'negative',
        label: 'Negative',
        pos: 16.0,
        length: 4.0,
        syntax: 'video_fx_select',
      },
    ];

    const xml1 = serializeVdjEditXml(doc);
    expect(xml1).toContain(
      `<Poi Name="Colorize On" Pos="4.0" Num="-1" Type="action" Action="effect_active &apos;colorize&apos; on &amp; effect_slider &apos;colorize&apos; 1 65%" />`
    );
    expect(xml1).toContain(
      `<Poi Name="Colorize Off" Pos="12.0" Num="-1" Type="action" Action="effect_active &apos;colorize&apos; off" />`
    );
    expect(xml1).toContain(
      `<Poi Name="Negative On" Pos="16.0" Num="-1" Type="action" Action="video_fx_select &apos;negative&apos; &amp; video_fx on" />`
    );
    expect(xml1).toContain(
      `<Poi Name="Negative Off" Pos="20.0" Num="-1" Type="action" Action="video_fx_select &apos;negative&apos; &amp; video_fx off" />`
    );

    // Re-parse and re-serialize: must reconstruct both FX clips with zero duplicate POIs!
    const reparsed = parseVdjEditXml(xml1);
    expect(reparsed.videoFxClips).toHaveLength(2);
    expect(reparsed.videoFxClips[0]).toMatchObject({
      preset: 'colorize',
      pos: 4,
      length: 8,
      sliderValue: 65,
    });
    expect(reparsed.videoFxClips[1]).toMatchObject({
      preset: 'negative',
      pos: 16,
      length: 4,
      syntax: 'video_fx_select',
    });

    const xml2 = serializeVdjEditXml(reparsed);
    expect((xml2.match(/Name="Colorize On"/g) ?? []).length).toBe(1);
    expect((xml2.match(/Name="Negative Off"/g) ?? []).length).toBe(1);
  });

  it('exports video_fx_select with video_fx_slider, avoids back-to-back Off/On collisions, sorts POIs by Pos, and stamps fresh LastModified & FileSize', () => {
    const origSongXml = `<Song FilePath="D:\\Track.mp3" FileSize="4180334" Flag="16">
\t<Tags Author="Jain" Title="Makeba" />
\t<Infos SongLength="125.0" LastModified="1700000000" />
\t<Poi Name="Start" Pos="0.036" Num="1" Type="cue" />
\t<Poi Name="16beat" Pos="7.78" Num="2" Type="cue" />
</Song>`;

    const beforeSec = Math.floor(Date.now() / 1000);
    const { dbiXml } = buildDbiXmlForSave({
      sourceSongOrDbiXml: origSongXml,
      targetVdjEditPath: 'D:\\Track (Edit).vdjedit',
      hasVideoClips: true,
      audioEdits: [],
      remapPoisFromOriginal: false,
      sourceDuration: 125,
    });

    const lastModMatch = /LastModified="(\d+)"/.exec(dbiXml);
    expect(lastModMatch).not.toBeNull();
    expect(Number(lastModMatch![1])).toBeGreaterThanOrEqual(beforeSec);

    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.rawDbiXml = dbiXml;
    doc.videoFxClips = [
      {
        id: 'fx1',
        preset: 'colorize',
        vdjName: 'colorize',
        label: 'Colorize',
        pos: 0.0,
        length: 2.0,
        syntax: 'video_fx_select',
        sliderValue: 58,
      },
      {
        id: 'fx2',
        preset: 'colorize',
        vdjName: 'colorize',
        label: 'Colorize',
        pos: 2.0,
        length: 2.0,
        syntax: 'video_fx_select',
        sliderValue: 42,
      },
      {
        id: 'fx3',
        preset: 'colorize',
        vdjName: 'colorize',
        label: 'Colorize',
        pos: 4.0,
        length: 2.0,
        syntax: 'video_fx_select',
        sliderValue: 87,
      },
    ];

    const xml = serializeVdjEditXml(doc);

    // Native VirtualDJ Video FX syntax with video_fx_slider
    expect(xml).toContain(
      `<Poi Name="Colorize On" Pos="0.0" Num="-1" Type="action" Action="video_fx_select &apos;colorize&apos; &amp; video_fx on &amp; video_fx_slider 1 58%" />`
    );
    expect(xml).toContain(
      `<Poi Name="Colorize On" Pos="2.0" Num="-1" Type="action" Action="video_fx_select &apos;colorize&apos; &amp; video_fx on &amp; video_fx_slider 1 42%" />`
    );
    expect(xml).toContain(
      `<Poi Name="Colorize On" Pos="4.0" Num="-1" Type="action" Action="video_fx_select &apos;colorize&apos; &amp; video_fx on &amp; video_fx_slider 1 87%" />`
    );
    // No colliding Off at 2.0 or 4.0; single clean Off at 6.0!
    expect((xml.match(/Name="Colorize Off"/g) ?? []).length).toBe(1);
    expect(xml).toContain(
      `<Poi Name="Colorize Off" Pos="6.0" Num="-1" Type="action" Action="video_fx_select &apos;colorize&apos; &amp; video_fx off" />`
    );

    // All <Poi> tags strictly sorted by Pos ascending (0.0 -> 0.036 -> 2.0 -> 4.0 -> 6.0 -> 7.78)
    const poiPositions = [...xml.matchAll(/<Poi\b[^>]*Pos="([^"]+)"/g)].map((m) =>
      Number(m[1])
    );
    expect(poiPositions).toEqual([0, 0.036, 2, 4, 6, 7.78]);

    // <dbi FileSize="..."> accurately matches actual UTF-8 byte length of the .vdjedit (NOT 4180334!)
    const fileSizeMatch = /<dbi\b[^>]*FileSize="(\d+)"/.exec(xml);
    expect(fileSizeMatch).not.toBeNull();
    expect(Number(fileSizeMatch![1])).toBe(new TextEncoder().encode(xml).length);

    // Round-trip restores all 3 consecutive Colorize clips with exact hue sliders!
    const reparsed = parseVdjEditXml(xml);
    expect(reparsed.videoFxClips).toHaveLength(3);
    expect(reparsed.videoFxClips.map((c) => [c.pos, c.length, c.sliderValue])).toEqual([
      [0, 2, 58],
      [2, 2, 42],
      [4, 2, 87],
    ]);
  });

  it('exports, formats, and round-trips all 5 VirtualDJ Colorize sliders (Color, Strength, Saturation, Speed, Brightness)', () => {
    const colorizeDef = getVideoFxPreset('colorize');
    expect(colorizeDef.sliders?.map((s) => s.label)).toEqual([
      'Color',
      'Strength',
      'Saturation',
      'Speed',
      'Brightness',
    ]);
    expect(formatVdjSliderDisplay(colorizeDef.sliders![0], 68)).toBe('245°');
    expect(formatVdjSliderDisplay(colorizeDef.sliders![1], 0)).toBe('0%');
    expect(formatVdjSliderDisplay(colorizeDef.sliders![2], 100)).toBe('100%');
    expect(formatVdjSliderDisplay(colorizeDef.sliders![3], 0)).toBe('OFF');
    expect(formatVdjSliderDisplay(colorizeDef.sliders![4], 72)).toBe('+44%');
    expect(formatVdjSliderDisplay(colorizeDef.sliders![4], 50)).toBe('0%');
    expect(formatVdjSliderDisplay(colorizeDef.sliders![4], 25)).toBe('-50%');

    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.videoFxClips = [
      {
        id: 'fx_col5',
        preset: 'colorize',
        vdjName: 'colorize',
        label: 'Colorize',
        pos: 4.0,
        length: 8.0,
        syntax: 'video_fx_select',
        sliderValue: 68,
        sliders: {
          1: 68,
          2: 0,
          3: 100,
          4: 0,
          5: 72,
        },
      },
    ];

    const xml = serializeVdjEditXml(doc);
    expect(xml).toContain(
      `<Poi Name="Colorize On" Pos="4.0" Num="-1" Type="action" Action="video_fx_select &apos;colorize&apos; &amp; video_fx on &amp; video_fx_slider 1 68% &amp; video_fx_slider 2 0% &amp; video_fx_slider 3 100% &amp; video_fx_slider 4 0% &amp; video_fx_slider 5 72%" />`
    );

    const reparsed = parseVdjEditXml(xml);
    expect(reparsed.videoFxClips).toHaveLength(1);
    expect(reparsed.videoFxClips[0].sliders).toEqual({
      1: 68,
      2: 0,
      3: 100,
      4: 0,
      5: 72,
    });
    expect(reparsed.videoFxClips[0].sliderValue).toBe(68);
  });

  it('exports and round-trips multi-slider VirtualDJ presets (Strobe, Boom Auto, Shake, Video Rotation, Blur)', () => {
    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.videoFxClips = [
      {
        id: 'fx_strobe',
        preset: 'strobe',
        vdjName: 'strobe',
        label: 'Strobe',
        pos: 2.0,
        length: 2.0,
        syntax: 'video_fx_select',
        sliders: getDefaultSlidersForPreset('strobe'),
      },
      {
        id: 'fx_boom',
        preset: 'boom',
        vdjName: 'boom auto',
        label: 'Boom Auto',
        pos: 6.0,
        length: 2.0,
        syntax: 'video_fx_select',
        sliders: getDefaultSlidersForPreset('boom'),
      },
      {
        id: 'fx_shake',
        preset: 'shake',
        vdjName: 'shake',
        label: 'Shake',
        pos: 10.0,
        length: 2.0,
        syntax: 'video_fx_select',
        sliders: getDefaultSlidersForPreset('shake'),
      },
      {
        id: 'fx_rot',
        preset: 'video_rotation',
        vdjName: 'VideoRotation',
        label: 'Video Rotation',
        pos: 14.0,
        length: 2.0,
        syntax: 'video_fx_select',
        sliders: getDefaultSlidersForPreset('video_rotation'),
      },
    ];

    const xml = serializeVdjEditXml(doc);
    expect(xml).toContain(
      `Action="video_fx_select &apos;strobe&apos; &amp; video_fx on &amp; video_fx_slider 1 48% &amp; video_fx_slider 2 0%"`
    );
    expect(xml).toContain(
      `Action="video_fx_select &apos;boom auto&apos; &amp; video_fx on &amp; video_fx_slider 1 27% &amp; video_fx_slider 2 40%"`
    );
    expect(xml).toContain(
      `Action="video_fx_select &apos;shake&apos; &amp; video_fx on &amp; video_fx_slider 1 42% &amp; video_fx_slider 2 0%"`
    );
    expect(xml).toContain(
      `Action="video_fx_select &apos;VideoRotation&apos; &amp; video_fx on &amp; video_fx_slider 1 100% &amp; video_fx_slider 2 0% &amp; video_fx_slider 3 8% &amp; video_fx_slider 4 25%"`
    );

    const reparsed = parseVdjEditXml(xml);
    expect(reparsed.videoFxClips).toHaveLength(4);
    expect(reparsed.videoFxClips.map((c) => c.preset)).toEqual([
      'strobe',
      'boom',
      'shake',
      'video_rotation',
    ]);
    expect(reparsed.videoFxClips[1].sliders).toEqual({ 1: 27, 2: 40 });
    expect(reparsed.videoFxClips[2].sliders).toEqual({ 1: 42, 2: 0 });
    expect(reparsed.videoFxClips[3].sliders).toEqual({ 1: 100, 2: 0, 3: 8, 4: 25 });
  });

  it('detects song maps onto beatgrid bars and exports/round-trips VirtualDJ <Scan SongMap> and Type="remix" POIs with exact ARGB colors', () => {
    // Verify VirtualDJ ARGB color conversion matches real VDJ database.xml values
    expect(hexToVdjArgb('#4a86e6')).toBe('4283074278');
    expect(vdjArgbToHex('4283074278')).toBe('#4a86e6');
    expect(getSongMapPreset('intro').vdjColor).toBe('4283074278');
    expect(getSongMapPreset('verse').vdjColor).toBe('4278255360');
    expect(getSongMapPreset('chorus').vdjColor).toBe('4294901760');
    expect(getSongMapPreset('breakdown').vdjColor).toBe('4294967040');

    // Synthetic 160s track @ 120 BPM (bar = 2.0s, 80 bars):
    // Bars 0-8: Intro (0.25), 8-24: Verse (0.55), 24-40: Chorus (0.95),
    // 40-56: Verse 2 (0.55), 56-64: Breakdown (0.20), 64-72: Chorus 2 (0.95), 72-80: Outro (0.25)
    const pps = 100;
    const duration = 160;
    const peaks = new Float32Array(duration * pps);
    const fillBars = (b0: number, b1: number, amp: number) => {
      for (let i = b0 * 2 * pps; i < b1 * 2 * pps; i++) {
        peaks[i] = amp;
      }
    };
    fillBars(0, 8, 0.25);
    fillBars(8, 24, 0.55);
    fillBars(24, 40, 0.95);
    fillBars(40, 56, 0.55);
    fillBars(56, 64, 0.2);
    fillBars(64, 72, 0.95);
    fillBars(72, 80, 0.25);

    const detected = detectSongMapsFromWaveform({
      peaks,
      peaksPerSec: pps,
      duration,
      beatDuration: 0.5,
      phase: 0,
    });

    expect(detected.length).toBeGreaterThanOrEqual(5);
    expect(detected[0].kind).toBe('intro');
    expect(detected[detected.length - 1].kind).toBe('outro');
    expect(detected.some((p) => p.kind === 'chorus')).toBe(true);
    expect(detected.some((p) => p.kind === 'breakdown')).toBe(true);

    // Export into .vdjedit XML and verify both native <Scan SongMap> and <Poi ... Type="remix" /> tags + clean round-trip
    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.songMaps = detected;
    const xml = serializeVdjEditXml(doc);
    expect(xml).toContain(`<Poi Name="Intro" Pos="0.0" Color="4283074278" Type="remix" />`);
    expect(xml).toContain(`Type="remix"`);
    expect(xml).toContain(`SongMap="0:0,`);

    const reparsed = parseVdjEditXml(xml);
    expect(reparsed.songMaps).toHaveLength(detected.length);
    expect(reparsed.songMaps.map((p) => p.name)).toEqual(detected.map((p) => p.name));
    expect(reparsed.songMaps[0].vdjColor).toBe('4283074278');

    // Re-serializing produces zero duplicate remix POIs
    const xml2 = serializeVdjEditXml(reparsed);
    expect((xml2.match(/Type="remix"/g) ?? []).length).toBe(detected.length);

    // Fresh document without rawDbiXml still gets <Scan ... SongMap="..." /> + Remix POIs so VirtualDJ preserves them
    const freshDoc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    freshDoc.rawDbiXml = undefined;
    freshDoc.meta.beatDuration = 0.5;
    freshDoc.meta.phase = 0.04;
    freshDoc.meta.songLength = 160;
    freshDoc.songMaps = detected;
    const freshXml = serializeVdjEditXml(freshDoc);
    expect(freshXml).toContain('<Scan Version="801" Bpm="0.5" Phase="0.04" Flag="32768" SongMap="');
    expect(freshXml).toContain(':13" />');
    expect(freshXml).toContain('<Poi Name="Intro" Pos="0.0" Color="4283074278" Type="remix" />');
  });

  it('auto-increments versioned .vdjedit paths cleanly for fresh VirtualDJ imports', () => {
    expect(computeNextVersionedPath('D:\\Song (SOUP! Video Edit).vdjedit')).toEqual({
      nextPath: 'D:\\Song (SOUP! Video Edit) v2.vdjedit',
      versionNumber: 2,
    });
    expect(computeNextVersionedPath('D:\\Song (SOUP! Video Edit) v2.vdjedit')).toEqual({
      nextPath: 'D:\\Song (SOUP! Video Edit) v3.vdjedit',
      versionNumber: 3,
    });
    expect(computeNextVersionedPath('D:\\Song (Edit v9).vdjedit')).toEqual({
      nextPath: 'D:\\Song (Edit v10).vdjedit',
      versionNumber: 10,
    });
  });

  it('always preserves existing hot cues while replacing old remix points and writing <Scan SongMap> on save', () => {
    const richDbi = `<dbi FilePath="D:\\Artist - Don't Stop (SOUP! Video Edit).vdjedit" FileSize="2000" Flag="318767168">
\t\t<Tags Author="Artist" Title="Don&apos;t Stop" Flag="1" />
\t\t<Infos SongLength="200.0" LastModified="1797150000" />
\t\t<Scan Version="801" Bpm="0.5" Phase="0.02" Flag="32770" />
\t\t<Poi Pos="0.02" Type="automix" Point="realStart" />
\t\t<Poi Name="Start" Pos="0.02" Num="1" Type="cue" />
\t\t<Poi Name="16beat" Pos="8.02" Num="2" Type="cue" />
\t\t<Poi Pos="32.02" Type="beatgrid" />
\t\t<Poi Name="Break 1" Pos="64.02" Type="remix" />
\t\t<Poi Name="End Break 1" Pos="80.02" Type="remix" />
\t\t<Poi Name="Melody UnMute" Pos="16.02" Num="-1" Type="action" Action="stem Melody 1" />
\t</dbi>`;

    const stripped = stripHotCuesAndRemixPoisFromDbi(richDbi);
    expect(stripped.removedCues).toBe(2);
    expect(stripped.removedRemix).toBe(2);
    expect(stripped.dbiXml).not.toContain('Type="cue"');
    expect(stripped.dbiXml).not.toContain('Type="remix"');
    expect(stripped.dbiXml).toContain('Type="beatgrid"');
    expect(stripped.dbiXml).toContain('Type="automix"');
    expect(stripped.dbiXml).toContain('stem Melody 1');

    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.source = "D:\\Artist - Don't Stop.mp3";
    doc.rawDbiXml = richDbi;
    doc.meta.songLength = 200;
    doc.songMaps = [
      {
        id: 'p1',
        kind: 'intro',
        name: 'Intro',
        pos: 0.02,
        color: '#4a86e6',
        vdjColor: '4283074278',
      },
      {
        id: 'p2',
        kind: 'chorus',
        name: 'Chorus',
        pos: 32.02,
        color: '#ef4444',
        vdjColor: '4294901760',
      },
    ];

    const xml = serializeVdjEditXml(doc);
    // Apostrophes escaped to &apos; matching VirtualDJ native XML
    expect(xml).toContain('source="D:\\Artist - Don&apos;t Stop.mp3"');
    // Existing hot cues are ALWAYS preserved!
    expect(xml).toContain('Name="Start" Pos="0.02" Num="1" Type="cue"');
    expect(xml).toContain('Name="16beat" Pos="8.02" Num="2" Type="cue"');
    // Old Break 1/End Break 1 remix POIs are replaced cleanly
    expect(xml).not.toContain('Name="Break 1"');
    expect(xml).not.toContain('Name="End Break 1"');
    // Structural POIs, native <Scan SongMap>, & new Song Map Remix POIs are written cleanly
    expect(xml).toContain('Type="beatgrid"');
    expect(xml).toContain('Point="realStart"');
    expect(xml).toContain('Action="stem Melody 1"');
    expect(xml).toContain('SongMap="0.02:0,32.02:8,200:13"');
    expect(xml).toContain('<Poi Name="Intro" Pos="0.02" Color="4283074278" Type="remix" />');
    expect(xml).toContain('<Poi Name="Chorus" Pos="32.02" Color="4294901760" Type="remix" />');
    expect((xml.match(/Type="remix"/g) ?? []).length).toBe(2);
  });

  it('keeps 100% of Song Maps on tracks with Track Cleaner <cut> edits and round-trips edited timestamps losslessly', () => {
    // Mirrors Justin Bieber - Up All Night (100 BPM, 0.60s beat, 2.40s bar, ~192s source)
    // with cuts [16.8..81.6] and [115.2..172.8] -> 69.6s edited length
    const audioEdits = [
      { id: 'c1', kind: 'cut' as const, pos: 16.8, length: 64.8 },
      { id: 'c2', kind: 'cut' as const, pos: 115.2, length: 57.6 },
    ];
    const pps = 50;
    const duration = 192;
    const peaks = new Float32Array(duration * pps);
    const fillRange = (t0: number, t1: number, amp: number) => {
      for (let i = Math.floor(t0 * pps); i < Math.min(peaks.length, Math.floor(t1 * pps)); i++) {
        peaks[i] = amp;
      }
    };
    fillRange(0, 16.8, 0.25); // Intro (audible)
    fillRange(16.8, 81.6, 0.9); // Cut #1 (removed!)
    fillRange(81.6, 98.4, 0.55); // Verse (audible)
    fillRange(98.4, 115.2, 0.95); // Chorus (audible)
    fillRange(115.2, 172.8, 0.4); // Cut #2 (removed!)
    fillRange(172.8, 192, 0.25); // Outro (audible)

    const detected = detectSongMapsFromWaveform({
      peaks,
      peaksPerSec: pps,
      duration,
      beatDuration: 0.6,
      phase: 0.02,
      audioEdits,
    });

    // Must detect at least 4 audible sections (Intro, cut-resume Verse, Chorus, cut-resume Outro)
    expect(detected.length).toBeGreaterThanOrEqual(4);
    // ZERO detected sections may fall strictly inside either <cut> region
    for (const sm of detected) {
      expect(sm.pos > 16.85 && sm.pos < 81.55).toBe(false);
      expect(sm.pos > 115.25 && sm.pos < 172.75).toBe(false);
    }

    // Export into .vdjedit XML -> 100% of detected sections must survive export!
    const doc = parseVdjEditXml(SAMPLE_AUDIO_EDIT);
    doc.audioEdits = audioEdits;
    doc.songMaps = detected;
    const xml1 = serializeVdjEditXml(doc);
    expect((xml1.match(/Type="remix"/g) ?? []).length).toBe(detected.length);
    expect(xml1).toContain('SongMap="');

    // Inverse unmapping restores exact source timestamps on re-open & re-save!
    expect(unmapPoiPositionFromAudioEdits(0.02, audioEdits)).toBeCloseTo(0.02, 2);
    expect(unmapPoiPositionFromAudioEdits(16.82, audioEdits)).toBeCloseTo(81.62, 2);
    expect(unmapPoiPositionFromAudioEdits(50.42, audioEdits)).toBeCloseTo(172.82, 2);

    const reparsed = parseVdjEditXml(xml1);
    expect(reparsed.songMaps).toHaveLength(detected.length);
    const xml2 = serializeVdjEditXml(reparsed);
    expect((xml2.match(/Type="remix"/g) ?? []).length).toBe(detected.length);

    // Even if a user manually drops a section inside a <cut>, export carries it to the cut exit seam
    const manualDoc = parseVdjEditXml(SAMPLE_AUDIO_EDIT);
    manualDoc.audioEdits = audioEdits;
    manualDoc.songMaps = [
      { id: 'm1', kind: 'intro', name: 'Intro', pos: 0.02, color: '#4a86e6', vdjColor: '4283074278' },
      { id: 'm2', kind: 'chorus', name: 'Chorus', pos: 48.0, color: '#ef4444', vdjColor: '4294901760' },
      { id: 'm3', kind: 'outro', name: 'Outro', pos: 172.82, color: '#4a86e6', vdjColor: '4283074278' },
    ];
    const manualXml = serializeVdjEditXml(manualDoc);
    expect(manualXml).toContain('Name="Intro" Pos="0.02"');
    expect(manualXml).toContain('Name="Chorus" Pos="16.8"');
    expect(manualXml).toContain('Name="Outro" Pos="50.42"');
    expect(manualXml).toContain('SongMap="0.02:0,16.8:8,50.42:1,69.648:13"');
    expect((manualXml.match(/Type="remix"/g) ?? []).length).toBe(3);
  });

  it('parses and serializes all 14 VirtualDJ Build 9860+ <Scan SongMap> codes and legacy extra.db JSON', () => {
    // Verify complete 14-code mapping (0..12 musical sections, 13 = Silence/End)
    expect(vdjCodeToSongMapKind(0)).toBe('intro');
    expect(vdjCodeToSongMapKind(1)).toBe('outro');
    expect(vdjCodeToSongMapKind(2)).toBe('buildup');
    expect(vdjCodeToSongMapKind(3)).toBe('drop');
    expect(vdjCodeToSongMapKind(4)).toBe('groove');
    expect(vdjCodeToSongMapKind(5)).toBe('breakdown');
    expect(vdjCodeToSongMapKind(6)).toBe('prechorus');
    expect(vdjCodeToSongMapKind(7)).toBe('postchorus');
    expect(vdjCodeToSongMapKind(8)).toBe('chorus');
    expect(vdjCodeToSongMapKind(9)).toBe('verse');
    expect(vdjCodeToSongMapKind(10)).toBe('bridge');
    expect(vdjCodeToSongMapKind(11)).toBe('break');
    expect(vdjCodeToSongMapKind(12)).toBe('instrumental');
    expect(vdjCodeToSongMapKind(13)).toBeNull();

    expect(songMapKindToVdjCode('intro')).toBe(0);
    expect(songMapKindToVdjCode('outro')).toBe(1);
    expect(songMapKindToVdjCode('buildup')).toBe(2);
    expect(songMapKindToVdjCode('drop')).toBe(3);
    expect(songMapKindToVdjCode('groove')).toBe(4);
    expect(songMapKindToVdjCode('breakdown')).toBe(5);
    expect(songMapKindToVdjCode('prechorus')).toBe(6);
    expect(songMapKindToVdjCode('postchorus')).toBe(7);
    expect(songMapKindToVdjCode('chorus')).toBe(8);
    expect(songMapKindToVdjCode('verse')).toBe(9);
    expect(songMapKindToVdjCode('bridge')).toBe(10);
    expect(songMapKindToVdjCode('break')).toBe(11);
    expect(songMapKindToVdjCode('instrumental')).toBe(12);

    // Real VirtualDJ Build 9860+ <Scan SongMap="..."> string
    const rawScanMap =
      '0:13,1.1101:0,30.381:9,66.381:8,84.395:9,120.41:8,138.44:7,156.45:9,174.46:8,210.49:1,228.44:13';
    const parsedScan = parseVdjScanSongMap(rawScanMap);
    expect(parsedScan.map((m) => [m.kind, m.name])).toEqual([
      ['intro', 'Intro'],
      ['verse', 'Verse'],
      ['chorus', 'Chorus'],
      ['verse', 'Verse 2'],
      ['chorus', 'Chorus 2'],
      ['postchorus', 'Post-Chorus'],
      ['verse', 'Verse 3'],
      ['chorus', 'Chorus 3'],
      ['outro', 'Outro'],
    ]);
    expect(parsedScan[0].pos).toBeCloseTo(1.1101, 4);

    // Serialize back with track duration emits 0:13 and <duration>:13 bookends
    expect(serializeVdjScanSongMap(parsedScan, 228.44)).toBe(rawScanMap);

    // Legacy extra.db JSON with negative leading millisecond offset (-70ms -> clamped to 0)
    const rawExtraDb =
      '[[-70,"INTRO"],[22155,"DROP"],[66463,"BUILDUP"],[81232,"DROP"],[125540,"BREAKDOWN"],[140310,"BUILDUP"],[177233,"DROP"],[221541,"OUTRO"]]';
    const parsedLegacy = parseVdjExtraDbSongMap(rawExtraDb);
    expect(parsedLegacy).toHaveLength(8);
    expect(parsedLegacy[0]).toMatchObject({ kind: 'intro', name: 'Intro', pos: 0 });
    expect(parsedLegacy[1]).toMatchObject({ kind: 'drop', name: 'Drop', pos: 22.155 });
    expect(parsedLegacy[4]).toMatchObject({ kind: 'breakdown', name: 'Breakdown', pos: 125.54 });
    expect(parsedLegacy[7]).toMatchObject({ kind: 'outro', name: 'Outro', pos: 221.541 });

    // Parsing a .vdjedit whose <dbi><Scan SongMap="..."> exists WITHOUT Type="remix" POIs
    const scanOnlyEdit = `<?xml version="1.0" encoding="UTF-8"?>
<edit source="D:\\Test.mp3" sourcesize="12345">
\t<dbi FilePath="D:\\Test.vdjedit" Flag="16">
\t\t<Infos SongLength="200.0" />
\t\t<Scan Version="801" Bpm="0.5" Phase="0.1" SongMap="0:13,0.5:0,30.5:4,106.5:5,121.5:2,136.5:3,180.5:1,200:13" />
\t</dbi>
</edit>`;
    const parsedEdit = parseVdjEditXml(scanOnlyEdit);
    expect(parsedEdit.meta.songMap).toContain('30.5:4');
    expect(parsedEdit.songMaps.map((m) => m.kind)).toEqual([
      'intro',
      'groove',
      'breakdown',
      'buildup',
      'drop',
      'outro',
    ]);
  });

  it('parses VirtualDJ extra.db word-by-word lyrics, groups lines, flags explicit words, and resolves active karaoke word', () => {
    const sampleVdjExtraDb = `[4.63-5.11] Guilty
[5.99-6.75] conscience.
[15.57-15.75] There
[15.85-16.09] goes
[16.13-16.29] my
[16.41-16.81] fucking
[16.93-17.71] conscience.`;

    const parsed = parseVdjLyricsText(sampleVdjExtraDb);
    expect(parsed.words).toHaveLength(7);
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].text).toBe('Guilty conscience.');
    expect(parsed.lines[0].hasExplicit).toBe(false);
    expect(parsed.lines[1].text).toBe('There goes my fucking conscience.');
    expect(parsed.lines[1].hasExplicit).toBe(true);
    expect(isExplicitLyricWord('fucking')).toBe(true);
    expect(isExplicitLyricWord('conscience.')).toBe(false);

    const active = findActiveLyricAtTime(
      { source: 'vdj-extra-db', words: parsed.words, lines: parsed.lines },
      16.5
    );
    expect(active.lineIndex).toBe(1);
    expect(active.activeWordIndex).toBe(3); // "fucking"

    // Also verifies standard .lrc sidecar parsing fallback
    const lrcParsed = parseVdjLyricsText('[00:15.03] Don\'t tell \'em\n[00:18.51] You ain\'t gotta tell em');
    expect(lrcParsed.lines).toHaveLength(2);
    expect(lrcParsed.lines[0].start).toBeCloseTo(15.03, 2);
    expect(lrcParsed.lines[1].start).toBeCloseTo(18.51, 2);
  });

  it('removes an individual VirtualDJ Hot Cue or clears only Hot Cues while keeping Remix Points, Beatgrid, and Action POIs', () => {
    const sampleDbi = `<dbi FilePath="D:\\Track.vdjedit" FileSize="1000" Flag="318767168">
\t\t<Tags Author="Artist" Title="Track" />
\t\t<Infos SongLength="180.0" />
\t\t<Scan Version="801" Bpm="0.5" Phase="0.02" Flag="32770" />
\t\t<Poi Name="Start" Pos="0.02" Num="1" Type="cue" />
\t\t<Poi Name="16beat" Pos="8.02" Num="2" Type="cue" />
\t\t<Poi Pos="0.02" Type="beatgrid" />
\t\t<Poi Name="Intro" Pos="0.02" Color="4283074278" Type="remix" />
\t\t<Poi Name="Colorize On" Pos="8.02" Num="-1" Type="action" Action="video_fx_select &apos;colorize&apos; &amp; video_fx on" />
\t</dbi>`;

    // Individual deletion of Hot Cue #2 "16beat" leaves Hot Cue #1, Beatgrid, Intro remix, and Colorize On intact!
    const single = removeCueFromDbi(sampleDbi, {
      pos: 8.02,
      type: 'cue',
      num: 2,
      name: '16beat',
    });
    expect(single.removed).toBe(true);
    expect(single.dbiXml).toContain('Name="Start" Pos="0.02" Num="1" Type="cue"');
    expect(single.dbiXml).not.toContain('Name="16beat"');
    expect(single.dbiXml).toContain('Type="beatgrid"');
    expect(single.dbiXml).toContain('Name="Intro"');
    expect(single.dbiXml).toContain('Name="Colorize On"');

    // Clear all Hot Cues removes only Type="cue", keeping Remix, Beatgrid, and Action POIs intact!
    const cleared = stripHotCuesOnlyFromDbi(sampleDbi);
    expect(cleared.removedCues).toBe(2);
    expect(cleared.dbiXml).not.toContain('Type="cue"');
    expect(cleared.dbiXml).toContain('Type="beatgrid"');
    expect(cleared.dbiXml).toContain('Name="Intro" Pos="0.02" Color="4283074278" Type="remix"');
    expect(cleared.dbiXml).toContain('Name="Colorize On"');
  });

  it('moves, resizes, edits text/words, splits, shifts, and round-trips lyrics through standard .lrc', () => {
    const line = createLyricLine(10.0, 4.0, 'Hands up in the air', 'lyr_1');
    expect(line.words).toHaveLength(5);
    expect(line.start).toBe(10.0);
    expect(line.end).toBe(14.0);

    // Move preserves duration and shifts all word timestamps by +2.5s
    const moved = moveLyricLine(line, 12.5);
    expect(moved.start).toBe(12.5);
    expect(moved.end).toBe(16.5);
    expect(moved.words[0].start).toBeCloseTo(12.5, 2);
    expect(moved.words[4].end).toBeCloseTo(16.5, 2);

    // Resize proportionally scales word timings into [12.5, 20.5] (2x span)
    const resized = resizeLyricLine(moved, 12.5, 20.5);
    expect(resized.end - resized.start).toBeCloseTo(8.0, 2);
    expect(resized.words[0].start).toBeCloseTo(12.5, 2);
    expect(resized.words[4].end).toBeCloseTo(20.5, 2);

    // Editing text with same word count preserves exact word timestamps + flags explicit words
    const sameCountEdited = updateLyricLineText(resized, 'Put shit in the air');
    expect(sameCountEdited.hasExplicit).toBe(true);
    expect(sameCountEdited.words[1].start).toBeCloseTo(resized.words[1].start, 3);
    expect(sameCountEdited.words[1].explicit).toBe(true);

    // Editing a single word updates text and re-computes explicit state
    const cleanWordEdited = updateLyricWord(sameCountEdited, sameCountEdited.words[1].id, {
      text: 'hands',
    });
    expect(cleanWordEdited.text).toBe('Put hands in the air');
    expect(cleanWordEdited.hasExplicit).toBe(false);

    // Splitting divides words cleanly into two chronological lines
    const split = splitLyricLineAt(cleanWordEdited, 16.0, 'lyr_2');
    expect(split).not.toBeNull();
    expect(split![0].words.length + split![1].words.length).toBe(5);
    expect(split![0].start).toBeLessThan(split![1].start);

    // Global shift + LRC export & reload round-trip preserves exact line spans
    const lyricsData = rebuildLyricsData(null, split!);
    const shifted = shiftAllLyrics(lyricsData, 1.5);
    expect(shifted.lines[0].start).toBeCloseTo(14.0, 2);

    const lrcText = serializeLyricsToLrc(shifted, { title: 'Test Remix', artist: 'DJ' });
    expect(lrcText).toContain('[ti:Test Remix]');
    expect(lrcText).toContain('[ar:DJ]');
    expect(lrcText).toContain('[00:14.00]');

    const reparsed = parseVdjLyricsText(lrcText);
    expect(reparsed.lines).toHaveLength(2);
    expect(reparsed.lines[0].text).toBe(shifted.lines[0].text);
    expect(reparsed.lines[0].start).toBeCloseTo(shifted.lines[0].start, 1);
    expect(reparsed.lines[1].text).toBe(shifted.lines[1].text);
    expect(reparsed.lines[1].end).toBeCloseTo(shifted.lines[1].end, 1);

    // VirtualDJ native extra.db word-by-word serialization & round-trip (#CUSTOM header)
    const vdjWords = serializeLyricsToVdjWords(shifted);
    expect(vdjWords.startsWith('#CUSTOM\n')).toBe(true);
    expect(vdjWords).toContain('[14.00-');
    expect(vdjWords).toContain('hands');
    const reparsedVdj = parseVdjLyricsText(vdjWords);
    expect(reparsedVdj.words).toHaveLength(5);
    expect(reparsedVdj.words[0].start).toBeCloseTo(14.0, 2);
  });

  it('clears VirtualDJ Karaoke flag (0x20) and sets Video flag (0x40) when saving a video .vdjedit', () => {
    const karaokeSourceSong = `<Song FilePath="D:\\Song.mp3" FileSize="4180334" Flag="301989920">
\t<Tags Author="Jain" Title="Makeba" />
\t<Infos SongLength="125.17" />
\t<Scan Version="801" Bpm="0.483866" Phase="0.036" />
</Song>`;
    const built = buildDbiXmlForSave({
      sourceSongOrDbiXml: karaokeSourceSong,
      targetVdjEditPath: 'D:\\Song.vdjedit',
      hasVideoClips: true,
      audioEdits: [],
      remapPoisFromOriginal: false,
      sourceDuration: 125.17,
    });
    const flagMatch = /\bFlag="(\d+)"/.exec(built.dbiXml);
    expect(flagMatch).not.toBeNull();
    const flag = Number(flagMatch![1]);
    expect(flag & 32).toBe(0);   // Karaoke bit (0x20) cleared!
    expect(flag & 64).toBe(64);  // Video bit (0x40) set!

    // Also verified through full serializeVdjEditXml when rawDbiXml already carries 0x60
    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.rawDbiXml = `<dbi FilePath="D:\\Song.vdjedit" Flag="268435552"><Infos SongLength="125.17" /></dbi>`;
    const xml = serializeVdjEditXml(doc);
    const outFlag = Number(/<dbi\b[^>]*\bFlag="(\d+)"/.exec(xml)![1]);
    expect(outFlag & 32).toBe(0);
    expect(outFlag & 64).toBe(64);
  });

  it('extracts, edits, and round-trips VirtualDJ Automix POIs cleanly through <dbi>', () => {
    const sample = `<?xml version="1.0" encoding="UTF-8"?>
<edit source="D:\\Song.mp3" sourcesize="12345">
\t<dbi FilePath="D:\\Song.vdjedit" Flag="64">
\t\t<Infos SongLength="180.0" />
\t\t<Scan Version="801" Bpm="0.5" Phase="0.036" />
\t\t<Poi Pos="0.036" Type="automix" Point="realStart" />
\t\t<Poi Pos="16.0" Type="automix" Point="fadeStart" />
\t\t<Poi Pos="160.0" Type="automix" Point="fadeEnd" />
\t\t<Poi Pos="178.5" Type="automix" Point="realEnd" />
\t</dbi>
</edit>`;

    const doc = parseVdjEditXml(sample);
    expect(doc.automixPois).toHaveLength(4);
    expect(doc.automixPois!.map((a) => [a.point, a.pos])).toEqual([
      ['realStart', 0.036],
      ['fadeStart', 16.0],
      ['fadeEnd', 160.0],
      ['realEnd', 178.5],
    ]);

    // Move fadeStart to 8.0 and add tempoEnd at 144.0
    doc.automixPois = [
      ...doc.automixPois!.map((a) => (a.point === 'fadeStart' ? { ...a, pos: 8.0 } : a)),
      { id: 'amx_new', point: 'tempoEnd', pos: 144.0 },
    ];

    const xml = serializeVdjEditXml(doc);
    expect(xml).toContain('<Poi Pos="8.0" Type="automix" Point="fadeStart" />');
    expect(xml).toContain('<Poi Pos="144.0" Type="automix" Point="tempoEnd" />');
    expect(xml).not.toContain('Pos="16.0" Type="automix" Point="fadeStart"');

    const reparsed = parseVdjEditXml(xml);
    expect(reparsed.automixPois).toHaveLength(5);
    expect(reparsed.automixPois!.find((a) => a.point === 'fadeStart')?.pos).toBeCloseTo(8.0, 3);
    expect(reparsed.automixPois!.find((a) => a.point === 'tempoEnd')?.pos).toBeCloseTo(144.0, 3);
  });

  it('registers installed VirtualDJ custom VFX plugins and round-trips their multi-slider Action POIs', () => {
    registerInstalledVideoFxPlugins([
      {
        id: 'plugin_soup',
        vdjName: 'Soup',
        label: 'Soup',
        dllPath: 'C:\\VirtualDJ\\Plugins64\\VideoEffect\\Soup.dll',
        sliders: [
          { index: 1, label: 'Wet/Dry', defaultValue: 100, format: 'percent' },
          { index: 2, label: 'Soup Depth', defaultValue: 23, format: 'percent' },
        ],
        buttons: [],
      },
      {
        id: 'plugin_my_new_laser',
        vdjName: 'MyNewLaser',
        label: 'MyNewLaser',
        dllPath: 'C:\\VirtualDJ\\Plugins64\\VideoEffect\\MyNewLaser.dll',
        sliders: [{ index: 1, label: 'Laser Power', defaultValue: 75, format: 'percent' }],
        buttons: [],
      },
    ]);

    expect(matchPresetFromVdjName('Soup')).toBe('soup');
    expect(matchPresetFromVdjName('Boombastic')).toBe('boombastic');
    expect(matchPresetFromVdjName('MyNewLaser')).toBe('plugin_my_new_laser');
    expect(getAllVideoFxPresets().some((p) => p.vdjName === 'MyNewLaser')).toBe(true);
    expect(getDefaultSlidersForPreset('plugin_my_new_laser')).toEqual({ 1: 75 });

    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.videoFxClips = [
      {
        id: 'fx_soup',
        preset: 'soup',
        vdjName: 'Soup',
        label: 'Soup',
        pos: 8.0,
        length: 4.0,
        syntax: 'video_fx_select',
        sliderValue: 100,
        sliders: { 1: 100, 2: 23 },
      },
    ];
    const xml = serializeVdjEditXml(doc);
    expect(xml).toContain(
      `Action="video_fx_select &apos;Soup&apos; &amp; video_fx on &amp; video_fx_slider 1 100% &amp; video_fx_slider 2 23%"`
    );
    const reparsed = parseVdjEditXml(xml);
    expect(reparsed.videoFxClips).toHaveLength(1);
    expect(reparsed.videoFxClips[0].preset).toBe('soup');
    expect(reparsed.videoFxClips[0].sliders).toEqual({ 1: 100, 2: 23 });
  });

  it('round-trips custom (VDJFX) clips intact through serialize -> parse -> serialize', () => {
    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.videoFxClips = [
      {
        id: 'fx_custom_1',
        preset: 'custom',
        vdjName: 'My Flash',
        label: 'My Flash',
        pos: 4.0,
        length: 2.5,
        syntax: 'custom',
        customOnAction: "set '$fx_on' 1 & video_fx 'strobe' on",
        customOffAction: "set '$fx_on' 0 & video_fx 'strobe' off",
      },
    ];
    const xml1 = serializeVdjEditXml(doc);
    expect(xml1).toContain('Name="My Flash On (VDJFX)"');
    expect(xml1).toContain('Name="My Flash Off (VDJFX)"');

    const reparsed = parseVdjEditXml(xml1);
    expect(reparsed.videoFxClips).toHaveLength(1);
    expect(reparsed.videoFxClips[0]).toMatchObject({
      preset: 'custom',
      syntax: 'custom',
      label: 'My Flash',
      customOnAction: "set '$fx_on' 1 & video_fx 'strobe' on",
      customOffAction: "set '$fx_on' 0 & video_fx 'strobe' off",
    });

    const xml2 = serializeVdjEditXml(reparsed);
    expect(xml2).toContain('Name="My Flash On (VDJFX)"');
    expect(xml2).toContain('Action="set &apos;$fx_on&apos; 1 &amp; video_fx &apos;strobe&apos; on"');
    expect(xml2).toContain('Action="set &apos;$fx_on&apos; 0 &amp; video_fx &apos;strobe&apos; off"');
  });

  it('preserves $var, $&, and $$ literals in POI names and actions without JS replace corruption', () => {
    const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
    doc.videoFxClips = [
      {
        id: 'fx_dollar',
        preset: 'custom',
        vdjName: 'Dollar $& $$',
        label: 'Dollar $& $$',
        pos: 2.0,
        length: 1.5,
        syntax: 'custom',
        customOnAction: "set '$var' 1 & log '$& $$ $1'",
        customOffAction: "set '$var' 0",
      },
    ];
    const xml = serializeVdjEditXml(doc);
    expect(xml).toContain('Name="Dollar $&amp; $$ On (VDJFX)"');
    expect(xml).toContain('Action="set &apos;$var&apos; 1 &amp; log &apos;$&amp; $$ $1&apos;"');
    expect(xml).not.toContain('</dbi> $$');
  });

  it('converges <dbi FileSize="..."> to the exact UTF-8 byte length across a 999->1000 digit boundary', () => {
    const encoder = new TextEncoder();
    let convergedCount = 0;
    for (let padLen = 100; padLen < 1200; padLen += 1) {
      const doc = parseVdjEditXml(SAMPLE_VIDEO_EDIT);
      doc.rawDbiXml = `<dbi FilePath="D:\\test.vdjedit" Flag="64">\r\n\t\t<Tags Comment="${'a'.repeat(padLen)}" />\r\n\t</dbi>`;
      const xml = serializeVdjEditXml(doc);
      const match = xml.match(/<dbi\b[^>]*\bFileSize="(\d+)"/);
      expect(match).not.toBeNull();
      const stamped = Number(match![1]);
      const actual = encoder.encode(xml).length;
      if (actual >= 1000) {
        expect(stamped).toBe(actual);
        convergedCount++;
        if (actual >= 1005) break;
      } else {
        expect(stamped).toBe(actual);
      }
    }
    expect(convergedCount).toBeGreaterThan(0);
  });
});
