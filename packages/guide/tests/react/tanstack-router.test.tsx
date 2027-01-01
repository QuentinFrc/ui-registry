// @vitest-environment jsdom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GuideRoot } from "../../src/react/index.js";
import { useGuideRouter } from "../../src/react/tanstack-router.js";
import { createGuideStep } from "../../src/step.js";
import type { GuideManager } from "../../src/types.js";
import { createManager, RECT, rectAttr, runOf, tour } from "./helpers.js";

const mountApp = async (
  manager: GuideManager,
  { basepath, url }: { basepath?: string; url: string }
) => {
  const root = createRootRoute({
    component: () => (
      <GuideRoot manager={manager} router={useGuideRouter()}>
        <Outlet />
      </GuideRoot>
    ),
  });
  const page = (path: string) =>
    createRoute({
      getParentRoute: () => root,
      path,
      component: () => <h1 data-rect={rectAttr(RECT)}>{path}</h1>,
    });
  const router = createRouter({
    basepath,
    history: createMemoryHistory({ initialEntries: [url] }),
    routeTree: root.addChildren([page("/groups"), page("/members")]),
  });
  const view = render(<RouterProvider router={router as never} />);
  await view.findByText("/groups");
  return { router, view };
};

const twoPages = (secondRoute: string) =>
  tour([
    { step: createGuideStep({ id: "a", target: "h1" }), route: "/groups" },
    { step: createGuideStep({ id: "b", target: "h1" }), route: secondRoute },
  ]);

const reaches = (manager: GuideManager, stepId: string) =>
  waitFor(() =>
    expect(runOf(manager, "tour")).toMatchObject({
      status: "active",
      step: { id: stepId },
    })
  );

describe("useGuideRouter (tanstack-router)", () => {
  beforeEach(() => {
    // jsdom has no scrolling; the router restores it on each navigation.
    vi.stubGlobal("scrollTo", vi.fn());
  });

  it.each([
    { name: "at the root", basepath: undefined, prefix: "" },
    { name: "under a basepath", basepath: "/app", prefix: "/app" },
  ])("navigates to the route of a step $name", async ({ basepath, prefix }) => {
    const { manager } = await createManager({ guides: [twoPages("/members")] });
    const { router, view } = await mountApp(manager, {
      basepath,
      url: `${prefix}/groups`,
    });

    act(() => {
      manager.start("tour");
    });
    await reaches(manager, "a");
    act(() => {
      manager.next();
    });
    await reaches(manager, "b");
    await view.findByText("/members");
    expect(router.history.location.pathname).toBe(`${prefix}/members`);
  });

  it("keeps the query and the hash of the route", async () => {
    const { manager } = await createManager({
      guides: [twoPages("/members?tab=roles#list")],
    });
    const { router } = await mountApp(manager, { url: "/groups" });

    act(() => {
      manager.start("tour");
    });
    await reaches(manager, "a");
    act(() => {
      manager.next();
    });
    await reaches(manager, "b");
    expect(router.history.location.href).toBe("/members?tab=roles#list");
  });
});
