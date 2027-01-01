---
"@ui-registries/guide": minor
---

First release. Guided tours for your UI, headless:

- `@ui-registries/guide`: steps, guides and the manager. Cross-page sequences, lifecycle hooks, steps shared between guides, resume after a reload, pluggable storage and placement. No dependency.
- `@ui-registries/guide/react`: `GuideRoot`, `useGuide`, `useGuideAnchor`, `GuideFrame` and `useGuideSpotlight` for React 19.
- `@ui-registries/guide/next` and `@ui-registries/guide/tanstack-router`: `useGuideRouter()` for the Next.js App Router and TanStack Router (optional peer dependencies).

The visible parts (tour frame, spotlight, welcome dialog) are in the shadcn registry: https://ui-registry.com/packages/guide.
