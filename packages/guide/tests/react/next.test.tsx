// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime.js";
import { type ReactNode, useMemo, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { GuideRoot } from "../../src/react/index.js";
import { useGuideRouter } from "../../src/react/next.js";
import { createGuideStep } from "../../src/step.js";
import type { GuideManager } from "../../src/types.js";
import {
  createManager,
  RECT,
  rectAttr,
  runOf,
  settle,
  tour,
} from "./helpers.js";

const push = vi.fn();

/** The contexts Next's App Router provides to `next/navigation`. */
const NextApp = ({ children }: { children: ReactNode }) => {
  const [pathname, setPathname] = useState("/groups");
  const router = useMemo(
    () =>
      ({
        push: (href: string) => {
          push(href);
          setPathname(href);
        },
      }) as AppRouterInstance,
    []
  );
  return (
    <AppRouterContext value={router}>
      <PathnameContext value={pathname}>
        <h1 data-rect={rectAttr(RECT)}>{pathname}</h1>
        {children}
      </PathnameContext>
    </AppRouterContext>
  );
};

const Root = ({ manager }: { manager: GuideManager }) => (
  <GuideRoot manager={manager} router={useGuideRouter()} />
);

describe("useGuideRouter (next)", () => {
  it("pushes the route of a step and follows the pathname", async () => {
    const { manager } = await createManager({
      guides: [
        tour([
          {
            step: createGuideStep({ id: "a", target: "h1" }),
            route: "/groups",
          },
          {
            step: createGuideStep({ id: "b", target: "h1" }),
            route: "/members",
          },
        ]),
      ],
    });
    render(
      <NextApp>
        <Root manager={manager} />
      </NextApp>
    );

    act(() => {
      manager.start("tour");
    });
    await settle();
    expect(runOf(manager, "tour")).toMatchObject({
      status: "active",
      step: { id: "a" },
    });
    expect(push).not.toHaveBeenCalled();

    act(() => {
      manager.next();
    });
    await settle();
    expect(push).toHaveBeenCalledExactlyOnceWith("/members");
    expect(runOf(manager, "tour")).toMatchObject({
      status: "active",
      step: { id: "b" },
    });
  });
});
