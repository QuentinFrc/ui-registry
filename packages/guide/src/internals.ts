import type {
  Align,
  GuideManager,
  GuideState,
  PlacementStrategy,
  Side,
  StepLifecycle,
} from "./types.js";

/**
 * Placement options of the current step, resolved entry > step > manager
 * (to place the Frame and draw the spotlight).
 */
export interface GuidePresentation {
  align: Align;
  /** The manager's `viewportMargin`. */
  margin: number;
  placement: PlacementStrategy;
  side: Side;
  sideOffset: number;
  spotlightPadding: number;
}

export interface AnchorOptions {
  /** The anchor's step renders a content: the wait also requires `registerContent`. */
  content?: boolean;
}

/** What `/react` needs from the manager and the app does not. */
export interface GuideInternals {
  /** Latest content registered for a step. */
  getContent(stepId: string): unknown;
  /** State at creation, before the storage is read: what a server renders. */
  getInitialState(): GuideState;
  /** `null` without a current step. */
  getPresentation(): GuidePresentation | null;
  registerAnchor(
    stepId: string,
    element: Element,
    options?: AnchorOptions
  ): () => void;
  registerContent(stepId: string, entry: unknown): () => void;
  registerLifecycle(stepId: string, hooks: StepLifecycle): () => void;
  /** Notified when an anchor or a content is (un)registered. */
  subscribeRegistry(listener: () => void): () => void;
}

/**
 * Carries the internals on the manager, out of its public type. A registered
 * symbol: the two entries of the package may be bundled apart.
 */
export const INTERNALS: unique symbol = Symbol.for(
  "@ui-registries/guide/internals"
);

export type InternalManager = GuideManager & {
  readonly [INTERNALS]: GuideInternals;
};

/** @internal */
export const internalsOf = (manager: GuideManager): GuideInternals =>
  (manager as InternalManager)[INTERNALS];
