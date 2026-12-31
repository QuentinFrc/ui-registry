/**
 * Internal environment interface of the manager. Type-only module.
 *
 * Every DOM concern goes through a driver injected in the manager, so that the
 * core stays pure logic (testable in `node` with a fake driver):
 * - the headless driver (no DOM: nothing resolves, nothing moves) is used
 *   without `window` (server, workers),
 * - the DOM driver (MutationObserver, ResizeObserver, `scrollend`, key
 *   listeners on `document`) is the default in a browser.
 *
 * @internal Not part of the public API; may change between lots.
 */
import type { Rect, ScrollOptions, Size } from "./types.js";

export type ResolvedScrollOptions = Required<ScrollOptions>;

export interface GuideDriver {
  /** Remembers the focused element; returns the restore. */
  captureFocus(): () => void;
  /**
   * Listens to `Escape`, `ArrowLeft` and `ArrowRight`; the handler gets the
   * `KeyboardEvent.key` and returns `true` when it handled it.
   */
  listenKeys(handler: (key: string) => boolean): () => void;
  /** Locks the page scroll; returns the release. */
  lockScroll(): () => void;
  /** Viewport-relative bounding rect. */
  measure(element: Element): Rect;
  /**
   * `querySelectorAll` on the document. May throw on an invalid selector
   * (the core catches it and resolves to "no target").
   */
  query(selector: string): readonly Element[];
  /** Brings the targets into view and resolves when scrolling settled. */
  scrollIntoView(
    elements: readonly Element[],
    options: ResolvedScrollOptions,
    signal: AbortSignal
  ): Promise<void>;
  /**
   * Tracks the targets of an active step (resize, child list mutations,
   * scroll); returns the cleanup.
   */
  track(elements: readonly Element[], onChange: () => void): () => void;
  /** Size of the layout viewport (placement view, spotlight clamp). */
  viewport(): Size;
  /**
   * Notifies when targets may have appeared, changed size or visibility
   * (DOM mutations, scroll, resize). Used while waiting for a step.
   */
  watch(onChange: () => void): () => void;
}
