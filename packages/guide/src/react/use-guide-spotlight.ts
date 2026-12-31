import { useMemo } from "react";
import { internalsOf } from "../internals.js";
import { spotlightPath } from "../spotlight.js";
import type { GuideRun, GuideState, Rect } from "../types.js";
import { useGuideLayout, useGuideRoot, useGuideState } from "./store.js";
import type { GuideSpotlight } from "./types.js";

const NO_RECTS: Rect[] = [];

const selectRun = (state: GuideState): GuideRun | null => state.run;

/**
 * Veil of the run: `active` while it exists (transitions included),
 * `clipPath` with one hole per target of its active step (`"none"`, a full
 * veil, without targets).
 */
export const useGuideSpotlight = (): GuideSpotlight => {
  const { manager } = useGuideRoot("useGuideSpotlight");
  const run = useGuideState(manager, selectRun);
  const layout = useGuideLayout(manager);
  const padding = internalsOf(manager).getPresentation()?.spotlightPadding;
  return useMemo(
    () => ({
      active: run !== null,
      clipPath:
        layout && padding !== undefined
          ? spotlightPath(layout.rects, padding, layout.viewport)
          : "none",
      rects: layout?.rects ?? NO_RECTS,
      run,
    }),
    [run, layout, padding]
  );
};
