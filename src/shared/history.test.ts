import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COALESCE_WINDOW_MS,
  MAX_HISTORY,
  createInitialDocHistory,
  docHistoryReducer,
} from './history';

interface TestDoc {
  value: number;
  label?: string;
}

describe('docHistoryReducer', () => {
  it('handles COMMIT, UNDO, and REDO round-trips', () => {
    let state = createInitialDocHistory<TestDoc>({ value: 0 });
    state = docHistoryReducer(state, { type: 'COMMIT', updater: (d) => ({ value: d.value + 1 }) });
    state = docHistoryReducer(state, { type: 'COMMIT', updater: (d) => ({ value: d.value + 1 }) });

    expect(state.doc.value).toBe(2);
    expect(state.past.map((d) => d.value)).toEqual([0, 1]);
    expect(state.future).toEqual([]);
    expect(state.dirty).toBe(true);

    state = docHistoryReducer(state, { type: 'UNDO' });
    expect(state.doc.value).toBe(1);
    expect(state.past.map((d) => d.value)).toEqual([0]);
    expect(state.future.map((d) => d.value)).toEqual([2]);

    state = docHistoryReducer(state, { type: 'REDO' });
    expect(state.doc.value).toBe(2);
    expect(state.past.map((d) => d.value)).toEqual([0, 1]);
    expect(state.future).toEqual([]);
  });

  it('is pure under React StrictMode double-invocation', () => {
    const initial = createInitialDocHistory<TestDoc>({ value: 10 });
    const action = { type: 'COMMIT' as const, updater: (d: TestDoc) => ({ value: d.value + 5 }), now: 100 };

    const first = docHistoryReducer(initial, action);
    const second = docHistoryReducer(initial, action);

    expect(first).toEqual(second);
    expect(first.past).toHaveLength(1);
    expect(second.past).toHaveLength(1);
    expect(initial.past).toHaveLength(0);
    expect(initial.dirty).toBe(false);
  });

  it('ignores no-op commits without marking dirty or clearing redo', () => {
    let state = createInitialDocHistory<TestDoc>({ value: 1 });
    state = docHistoryReducer(state, { type: 'COMMIT', updater: () => ({ value: 2 }) });
    state = docHistoryReducer(state, { type: 'UNDO' });
    state = docHistoryReducer(state, { type: 'SET_DIRTY', dirty: false });

    const before = state;
    const after = docHistoryReducer(state, { type: 'COMMIT', updater: (prev) => prev });

    expect(after).toBe(before);
    expect(after.dirty).toBe(false);
    expect(after.future.map((d) => d.value)).toEqual([2]);
    expect(after.past).toEqual([]);
  });

  it('caps history length at MAX_HISTORY across COMMIT, UNDO, and REDO', () => {
    let state = createInitialDocHistory<TestDoc>({ value: 0 });
    for (let i = 1; i <= MAX_HISTORY + 25; i++) {
      state = docHistoryReducer(state, {
        type: 'COMMIT',
        updater: () => ({ value: i }),
        now: i * 1000,
      });
    }
    expect(state.past).toHaveLength(MAX_HISTORY);
    expect(state.doc.value).toBe(MAX_HISTORY + 25);

    for (let i = 0; i < MAX_HISTORY + 5; i++) {
      state = docHistoryReducer(state, { type: 'UNDO' });
    }
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(MAX_HISTORY);

    for (let i = 0; i < MAX_HISTORY + 5; i++) {
      state = docHistoryReducer(state, { type: 'REDO' });
    }
    expect(state.future).toHaveLength(0);
    expect(state.past).toHaveLength(MAX_HISTORY);
  });

  it('batches DRAG_UPDATE and DRAG_COMMIT into a single undo entry and skips no-op drags', () => {
    const startDoc: TestDoc = { value: 1 };
    let state = createInitialDocHistory<TestDoc>(startDoc);

    // Multi-frame drag collapses to 1 undo entry
    state = docHistoryReducer(state, { type: 'DRAG_UPDATE', updater: () => ({ value: 2 }) });
    state = docHistoryReducer(state, { type: 'DRAG_UPDATE', updater: () => ({ value: 3 }) });
    state = docHistoryReducer(state, { type: 'DRAG_UPDATE', updater: () => ({ value: 4 }) });
    expect(state.past).toHaveLength(0);
    expect(state.doc.value).toBe(4);

    state = docHistoryReducer(state, { type: 'DRAG_COMMIT' });
    expect(state.past.map((d) => d.value)).toEqual([1]);
    expect(state.dragSnapshot).toBeNull();
    expect(state.dirty).toBe(true);

    // No-op drag (snapping back to original reference) produces zero history entries
    const orig = state.doc;
    state = docHistoryReducer(state, { type: 'SET_DIRTY', dirty: false });
    state = docHistoryReducer(state, { type: 'DRAG_UPDATE', updater: () => ({ value: 99 }) });
    state = docHistoryReducer(state, { type: 'DRAG_UPDATE', updater: () => orig });
    state = docHistoryReducer(state, { type: 'DRAG_COMMIT' });
    expect(state.past).toHaveLength(1);
    expect(state.dirty).toBe(false);
    expect(state.dragSnapshot).toBeNull();
  });

  it('coalesces rapid slider commits with the same key inside the rolling window', () => {
    let state = createInitialDocHistory<TestDoc>({ value: 0 });
    for (let i = 1; i <= 80; i++) {
      state = docHistoryReducer(state, {
        type: 'COMMIT',
        updater: () => ({ value: i }),
        coalesceKey: 'video-speed:clip1',
        now: 1000 + i * 50,
      });
    }
    expect(state.doc.value).toBe(80);
    expect(state.past.map((d) => d.value)).toEqual([0]);

    // After window expires, a new undo entry is pushed
    state = docHistoryReducer(state, {
      type: 'COMMIT',
      updater: () => ({ value: 81 }),
      coalesceKey: 'video-speed:clip1',
      now: 1000 + 80 * 50 + DEFAULT_COALESCE_WINDOW_MS + 1,
    });
    expect(state.past.map((d) => d.value)).toEqual([0, 80]);

    // Different key pushes a new undo entry even immediately
    state = docHistoryReducer(state, {
      type: 'COMMIT',
      updater: () => ({ value: 82 }),
      coalesceKey: 'vfx-slider:fx1',
      now: 1000 + 80 * 50 + DEFAULT_COALESCE_WINDOW_MS + 2,
    });
    expect(state.past.map((d) => d.value)).toEqual([0, 80, 81]);

    // UNDO breaks coalescing chain
    state = docHistoryReducer(state, { type: 'UNDO' });
    state = docHistoryReducer(state, {
      type: 'COMMIT',
      updater: () => ({ value: 83 }),
      coalesceKey: 'vfx-slider:fx1',
      now: 1000 + 80 * 50 + DEFAULT_COALESCE_WINDOW_MS + 3,
    });
    expect(state.past.map((d) => d.value)).toEqual([0, 80, 81]);
    expect(state.doc.value).toBe(83);
  });

  it('RESET clears past, future, dragSnapshot, lastCoalesce, and sets dirty', () => {
    let state = createInitialDocHistory<TestDoc>({ value: 1 });
    state = docHistoryReducer(state, {
      type: 'COMMIT',
      updater: () => ({ value: 2 }),
      coalesceKey: 'k',
      now: 100,
    });
    state = docHistoryReducer(state, { type: 'DRAG_UPDATE', updater: () => ({ value: 3 }) });

    state = docHistoryReducer(state, { type: 'RESET', doc: { value: 42 } });
    expect(state).toEqual({
      doc: { value: 42 },
      past: [],
      future: [],
      dirty: false,
      dragSnapshot: null,
      lastCoalesce: null,
    });
  });
});
