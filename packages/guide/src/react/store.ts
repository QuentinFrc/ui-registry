import {
  createContext,
  use,
  useCallback,
  useRef,
  useSyncExternalStore,
} from "react";
import { internalsOf } from "../internals.js";
import type {
  GuideLayout,
  GuideManager,
  GuideRun,
  GuideState,
  GuideStep,
} from "../types.js";
import type { GuideContent, GuideContext } from "./types.js";

// ---------------------------------------------------------------------------
// Root context

export interface GuideRootValue {
  /** Prefix of the `ids` given to contents (unique per `GuideRoot`). */
  idPrefix: string;
  manager: GuideManager;
}

export const GuideRootContext = createContext<GuideRootValue | null>(null);

export const useGuideRoot = (caller: string): GuideRootValue => {
  const value = use(GuideRootContext);
  if (!value) {
    throw new Error(`${caller} must be used within <GuideRoot>.`);
  }
  return value;
};

// ---------------------------------------------------------------------------
// Subscriptions

interface Emitter {
  emit(): void;
  subscribe(listener: () => void): () => void;
}

const createEmitter = (): Emitter => {
  const listeners = new Set<() => void>();
  return {
    emit: () => {
      for (const listener of [...listeners]) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/**
 * Selected slice of the manager's state. The result is cached per state and
 * selector, so a selector may derive a new object.
 */
export const useGuideState = <T>(
  manager: GuideManager,
  selector: (state: GuideState) => T
): T => {
  const cache = useRef<{
    state: GuideState;
    selector: (state: GuideState) => T;
    value: T;
  } | null>(null);
  const getSnapshot = useCallback(() => {
    const state = manager.getState();
    const cached = cache.current;
    if (cached && cached.state === state && cached.selector === selector) {
      return cached.value;
    }
    const value = selector(state);
    cache.current = { state, selector, value };
    return value;
  }, [manager, selector]);
  // The storage may be read before React hydrates: hydrating on the initial
  // state matches the server markup, whatever the records are.
  const initial = useRef<{ selector: typeof selector; value: T } | null>(null);
  const getServerSnapshot = useCallback(() => {
    if (initial.current?.selector !== selector) {
      const state = internalsOf(manager).getInitialState();
      initial.current = { selector, value: selector(state) };
    }
    return initial.current.value;
  }, [manager, selector]);
  return useSyncExternalStore(
    manager.subscribe,
    getSnapshot,
    getServerSnapshot
  );
};

const noLayout = (): null => null;

/** Rects of the active step's targets (`null` without an active step). */
export const useGuideLayout = (manager: GuideManager): GuideLayout | null =>
  useSyncExternalStore(manager.subscribeLayout, manager.getLayout, noLayout);

// ---------------------------------------------------------------------------
// Guide context

const WHITESPACE = /\s+/g;

export type ActiveRun = GuideRun & { step: GuideStep };

export const createGuideContext = (
  manager: GuideManager,
  run: ActiveRun,
  idPrefix: string
): GuideContext => {
  const { guide, step, index, total, dismissible } = run;
  const base = `${idPrefix}${guide.id.replace(WHITESPACE, "-")}`;
  // A content may call these late (after a request): never on another guide.
  const isCurrent = () => manager.getState().run?.guide.id === guide.id;
  return {
    guide,
    step,
    index,
    total,
    isFirst: index === 0,
    isLast: index === total - 1,
    dismissible,
    next: () => {
      if (isCurrent()) {
        manager.next();
      }
    },
    prev: () => {
      if (isCurrent()) {
        manager.prev();
      }
    },
    end: (reason) => {
      if (isCurrent()) {
        manager.end(reason);
      }
    },
    ids: { title: `${base}-title`, description: `${base}-description` },
  };
};

// ---------------------------------------------------------------------------
// Content slot

/**
 * What `useGuideAnchor` registers as the content of a step (`registerContent`).
 * Mutable: the anchor keeps the latest `content` in it and
 * notifies the Frame outlet; the outlet gives back its DOM node (portal mode).
 */
export interface ContentSlot {
  content: GuideContent | undefined;
  getOutlet(): Element | null;
  getVersion(): number;
  notify(): void;
  portal: boolean;
  /** Sets the portal target; returns its release. */
  setOutlet(node: Element): () => void;
  subscribe(listener: () => void): () => void;
}

export const createContentSlot = (): ContentSlot => {
  const emitter = createEmitter();
  let version = 0;
  let outlet: Element | null = null;
  const notify = () => {
    version += 1;
    emitter.emit();
  };
  return {
    content: undefined,
    portal: false,
    getOutlet: () => outlet,
    getVersion: () => version,
    notify,
    subscribe: emitter.subscribe,
    setOutlet: (node) => {
      outlet = node;
      notify();
      return () => {
        if (outlet === node) {
          outlet = null;
          notify();
        }
      };
    },
  };
};
