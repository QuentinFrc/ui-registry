# @ui-registries/guide

Guide users through your UI: steps anchored on elements, ordered into guides that can cross pages, with lifecycle hooks and persistence.

> Status: alpha. The vanilla entry (core, DOM, placement, spotlight), the React bindings (`@ui-registries/guide/react`), the router entries (`/next`, `/tanstack-router`) and the registry items (tour frame, spotlight, welcome dialog) are available. API may change.

## Install

```sh
pnpm add @ui-registries/guide
# Optional: the shadcn frames (files you own once installed)
pnpm dlx shadcn@latest add https://ui-registry.com/r/guide/tour-frame.json
pnpm dlx shadcn@latest add https://ui-registry.com/r/guide/guide-spotlight.json
```

## Usage

```ts
import {
  createGuideManager,
  createGuideStep,
  defineGuide,
  localStorageAdapter,
  onPage,
} from "@ui-registries/guide";

const createGroup = createGuideStep({ id: "groups.create", target: ".group-row" });
const dealer = createGuideStep({ id: "deals.dealer", side: "right" });

const onboarding = defineGuide({
  id: "onboarding",
  version: 1,
  steps: [
    ...onPage("/groups", [createGroup]),
    ...onPage("/deals/new", [
      { step: dealer, beforeEnter: () => editor.openTab("auction") },
    ]),
  ],
});

export const guides = createGuideManager({
  guides: [onboarding],
  storage: localStorageAdapter(), // default; memoryAdapter() for tests
  onEvent: (event) => analytics.track(event.type, event),
});

guides.setRouter({ pathname: location.pathname, navigate: (path) => router.push(path) });
guides.start("onboarding"); // resumes an in-progress record by default
guides.next();
guides.end("completed");
```

In a browser, the manager resolves targets in the DOM (registered anchors first, then the step's `target`), waits for them (`MutationObserver`), scrolls them into view (`scroll: { behavior, block, lock }`, `"auto"` respects `prefers-reduced-motion`) and tracks them while active (`ResizeObserver`, scroll, resize, `visualViewport`). Without `window`, nothing resolves and no run becomes active.

The manager exposes a slow state (`getState` / `subscribe`: the current run and the records) and a fast layout channel (`getLayout` / `subscribeLayout`). In e2e tests or the console, exposing it is enough: `window.__guides = guides`.

One guide runs at a time: starting another one is refused, unless `start(id, { replace: true })` ends the current run first. Only `start()` starts a guide.

## Geometry

The layout channel gives the targets' rects, the placement view (`collisionContainer` or viewport) and the viewport size. Two pure helpers turn it into pixels:

```ts
import { defaultPlacement, spotlightPath } from "@ui-registries/guide";

const layout = guides.getLayout();
if (layout) {
  // Veil with one hole per target (padded, merged when overlapping).
  veil.style.clipPath = spotlightPath(layout.rects, 8, layout.viewport);

  // Requested side, then opposite, then perpendiculars; `side` is the effective one.
  const { x, y, side } = defaultPlacement({
    targets: layout.rects,
    floating: { width: card.offsetWidth, height: card.offsetHeight },
    side: "bottom",
    align: "center",
    sideOffset: 16,
    margin: 20,
    view: layout.view,
    // Avoid covering the (padded) spotlights.
    obstacles: layout.rects.map((r) => ({
      x: r.x - 8,
      y: r.y - 8,
      width: r.width + 16,
      height: r.height + 16,
    })),
  });
}
```

## React

`@ui-registries/guide/react` (React 19, optional peer dependency) binds the manager to your tree. Everything is headless: the Frame and the veil are yours.

```tsx
"use client";
import {
  GuideFrame,
  GuideRoot,
  useGuideAnchor,
  useGuideSpotlight,
} from "@ui-registries/guide/react";

// Root: provides the manager and gives it the router, on each new pathname.
<GuideRoot manager={guides} router={{ pathname, navigate: (path) => router.push(path) }}>
  {children}
  <Veil />
  <TourFrame />
</GuideRoot>;

// Anchor: the component that owns the target also owns the step's content.
// `content` is called with the context and sees the closure (props, state).
function CreateGroupButton() {
  const { ref } = useGuideAnchor(createGroup, {
    content: (ctx) => <p id={ctx.ids.title}>Create your first group</p>,
    // Hooks go in a component: (ctx) => <CreateGroupHelp ctx={ctx} />
    // To inherit local providers: `portal: true`, and render `{portal}`.
  });
  return <Button ref={ref}>New group</Button>;
}

// Frame of the current run; position, aria and data attributes in floatingProps.
function TourFrame() {
  return (
    <GuideFrame>
      {(frame) => (
        <Card {...frame.floatingProps}>
          <frame.Content />
          <footer>
            {frame.index + 1}/{frame.total}
            <button onClick={frame.next}>{frame.isLast ? "Done" : "Next"}</button>
          </footer>
        </Card>
      )}
    </GuideFrame>
  );
}

// Veil: full while the run transitions, one hole per target once active.
function Veil() {
  const { active, clipPath } = useGuideSpotlight();
  return active ? <div className="fixed inset-0 bg-black/50" style={{ clipPath }} /> : null;
}
```

`useGuide(selector?)` returns the state (or the selected slice) with `start`, `next`, `prev`, `goTo`, `end`, `dismiss` and `resetRecord`; `useGuide((state) => state.run)` follows the current run. `next`, `prev`, `goTo` and `end` act on that run: they take no guide id. `useGuideAnchor` also takes `lifecycle` (local hooks) and `enabled`.

`useGuideRouter()` gives `GuideRoot` its router, from the entry of yours (an optional peer dependency):

```tsx
import { useGuideRouter } from "@ui-registries/guide/next"; // App Router
import { useGuideRouter } from "@ui-registries/guide/tanstack-router";

<GuideRoot manager={guides} router={useGuideRouter()}>
```

Any other router: `{ pathname, navigate }`, as above. TanStack Router: call it in the root route, under the `RouterProvider`; with a `basepath`, write the routes of the guides without it.

`GuideRoot` pushes the router and its pathname in a layout effect, which runs after the layout effects of its children: start guides from events or `useEffect`, not from a child's `useLayoutEffect` on its first commit (a route would find no router yet).

## Registry

The shadcn registry ships the visible parts for base-nova (Base UI), built on the React bindings:

| Item | Role |
| --- | --- |
| `tour-frame` | `TourFrame`: Frame of the run (`Card` + `Button`): content, "Step 1 of 3", Skip / Previous / Next / Finish. Skip is hidden when the step is not dismissible. Props: `labels` (the buttons and `step`, the counter; `step: null` hides it), `className`. Also `TourTitle` / `TourDescription`, which set the aria ids. |
| `guide-spotlight` | `GuideSpotlight`: `bg-black/50` veil with one hole per target; a click dismisses the run (`closeOnClick`, default `true`). |
| `welcome-dialog` | `WelcomeDialog`: `AlertDialog` proposing a guide once hydrated: Start, or Resume / Start over for an in-progress record, and Skip. |

```sh
pnpm dlx shadcn@latest add https://ui-registry.com/r/guide/welcome-dialog.json
```

```tsx
<GuideRoot manager={guides} router={useGuideRouter()}>
  {children}
  <GuideSpotlight />
  <TourFrame labels={{ finish: "Got it" }} />
  <WelcomeDialog
    guideId="onboarding"
    title="Welcome!"
    description="A one-minute tour of the essentials."
  />
</GuideRoot>
```

`dismiss(guideId)` records a guide as dismissed without starting it (keeping the step of an in-progress record): that is the welcome dialog's Skip.

See [ui-registry.com/packages/guide](https://ui-registry.com/packages/guide) for the case study.
