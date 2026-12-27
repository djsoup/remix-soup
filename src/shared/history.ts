export const MAX_HISTORY = 80;
export const DEFAULT_COALESCE_WINDOW_MS = 600;

export interface DocHistoryState<T> {
  doc: T;
  past: T[];
  future: T[];
  dirty: boolean;
  dragSnapshot: T | null;
  lastCoalesce: { key: string; at: number } | null;
}

export type DocHistoryAction<T> =
  | { type: 'RESET'; doc: T; dirty?: boolean }
  | { type: 'REPLACE_SILENT'; updater: (prev: T) => T; dirty?: boolean }
  | { type: 'SET_DIRTY'; dirty: boolean }
  | {
      type: 'COMMIT';
      updater: (prev: T) => T;
      coalesceKey?: string;
      now?: number;
      coalesceWindowMs?: number;
    }
  | { type: 'DRAG_UPDATE'; updater: (prev: T) => T }
  | { type: 'DRAG_COMMIT' }
  | { type: 'UNDO' }
  | { type: 'REDO' };

export function createInitialDocHistory<T>(doc: T): DocHistoryState<T> {
  return {
    doc,
    past: [],
    future: [],
    dirty: false,
    dragSnapshot: null,
    lastCoalesce: null,
  };
}

/**
 * Pure, React StrictMode-safe undo/redo history reducer with:
 * - No-op commit guard (`Object.is(next, state.doc)` leaves dirty/redo untouched)
 * - Symmetric `MAX_HISTORY` capping on commit, drag commit, undo, and redo
 * - Single-snapshot drag batching (`DRAG_UPDATE` + `DRAG_COMMIT`)
 * - Rolling-window coalescing for rapid slider/numeric commits via `coalesceKey`
 */
export function docHistoryReducer<T>(
  state: DocHistoryState<T>,
  action: DocHistoryAction<T>
): DocHistoryState<T> {
  switch (action.type) {
    case 'RESET':
      return {
        doc: action.doc,
        past: [],
        future: [],
        dirty: action.dirty ?? false,
        dragSnapshot: null,
        lastCoalesce: null,
      };

    case 'REPLACE_SILENT': {
      const next = action.updater(state.doc);
      if (Object.is(next, state.doc) && action.dirty === undefined) {
        return state;
      }
      return {
        ...state,
        doc: next,
        dirty: action.dirty ?? state.dirty,
        dragSnapshot: null,
        lastCoalesce: null,
      };
    }

    case 'SET_DIRTY':
      if (state.dirty === action.dirty) return state;
      return { ...state, dirty: action.dirty };

    case 'COMMIT': {
      const next = action.updater(state.doc);
      if (Object.is(next, state.doc)) {
        return state;
      }
      const now = action.now ?? Date.now();
      const windowMs = action.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS;
      const canCoalesce =
        Boolean(action.coalesceKey) &&
        state.lastCoalesce !== null &&
        state.lastCoalesce.key === action.coalesceKey &&
        now - state.lastCoalesce.at <= windowMs &&
        state.past.length > 0;

      if (canCoalesce && action.coalesceKey) {
        return {
          ...state,
          doc: next,
          future: [],
          dirty: true,
          dragSnapshot: null,
          lastCoalesce: { key: action.coalesceKey, at: now },
        };
      }

      return {
        doc: next,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), state.doc],
        future: [],
        dirty: true,
        dragSnapshot: null,
        lastCoalesce: action.coalesceKey ? { key: action.coalesceKey, at: now } : null,
      };
    }

    case 'DRAG_UPDATE': {
      const next = action.updater(state.doc);
      if (Object.is(next, state.doc)) {
        return state;
      }
      return {
        ...state,
        doc: next,
        dragSnapshot: state.dragSnapshot ?? state.doc,
        lastCoalesce: null,
      };
    }

    case 'DRAG_COMMIT': {
      if (state.dragSnapshot === null) {
        return state;
      }
      if (Object.is(state.doc, state.dragSnapshot)) {
        return {
          ...state,
          dragSnapshot: null,
          lastCoalesce: null,
        };
      }
      return {
        ...state,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), state.dragSnapshot],
        future: [],
        dirty: true,
        dragSnapshot: null,
        lastCoalesce: null,
      };
    }

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        doc: previous,
        past: state.past.slice(0, -1),
        future: [state.doc, ...state.future].slice(0, MAX_HISTORY),
        dirty: true,
        dragSnapshot: null,
        lastCoalesce: null,
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const [next, ...rest] = state.future;
      return {
        doc: next,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), state.doc],
        future: rest,
        dirty: true,
        dragSnapshot: null,
        lastCoalesce: null,
      };
    }
  }
}
