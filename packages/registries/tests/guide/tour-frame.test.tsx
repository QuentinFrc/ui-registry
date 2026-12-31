import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  createGuideManager,
  createGuideStep,
  defineGuide,
  type GuideManager,
  type GuideStep,
  memoryAdapter,
  type Rect,
} from "@ui-registries/guide";
import {
  GuideRoot,
  useGuideAnchor,
  type WithGuideContext,
} from "@ui-registries/guide/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GuideSpotlight } from "../../guide/registry/base-nova/guide/guide-spotlight";
import {
  TourDescription,
  TourFrame,
  type TourFrameProps,
  TourTitle,
} from "../../guide/registry/base-nova/guide/tour-frame";

const TARGET: Rect = { x: 300, y: 200, width: 200, height: 40 };
const FRAME: Rect = { x: 0, y: 0, width: 240, height: 120 };

const rectAttr = ({ x, y, width, height }: Rect) =>
  `${x},${y},${width},${height}`;

const readRect = (element: Element): Rect => {
  // The frame is measured like the targets.
  if (element.getAttribute("data-slot") === "tour-frame") {
    return FRAME;
  }
  const [x = 0, y = 0, width = 0, height = 0] = (
    element.getAttribute("data-rect") ?? ""
  )
    .split(",")
    .map(Number);
  return { x, y, width, height };
};

class NoopObserver {
  observe() {
    // Layout is read from `data-rect`; nothing to observe.
  }
  unobserve() {
    // See `observe`.
  }
  disconnect() {
    // See `observe`.
  }
}

const managers: GuideManager[] = [];

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoopObserver);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    setTimeout(() => callback(0), 0)
  );
  vi.stubGlobal("cancelAnimationFrame", (handle: number) =>
    clearTimeout(handle)
  );
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const { x, y, width, height } = readRect(this);
      return {
        x,
        y,
        left: x,
        top: y,
        width,
        height,
        right: x + width,
        bottom: y + height,
        toJSON: () => ({}),
      } as DOMRect;
    }
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return readRect(this).width;
    }
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return readRect(this).height;
    }
  );
});

afterEach(() => {
  cleanup();
  for (const manager of managers.splice(0)) {
    manager.destroy();
  }
});

/** Lets the manager's transitions and the layout frames settle. */
const settle = async () => {
  await act(async () => {
    for (let round = 0; round < 10; round += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
};

const first = createGuideStep({ id: "first" });
const second = createGuideStep({ id: "second" });

const Content = ({ ctx }: WithGuideContext) => (
  <>
    <TourTitle ctx={ctx}>{`Title ${ctx.step.id}`}</TourTitle>
    <TourDescription ctx={ctx}>{`About ${ctx.step.id}`}</TourDescription>
  </>
);

const Target = ({ step }: { step: GuideStep }) => {
  const { ref } = useGuideAnchor(step, { content: Content });
  return (
    <button data-rect={rectAttr(TARGET)} ref={ref} type="button">
      {`target ${step.id}`}
    </button>
  );
};

const setup = async ({
  dismissible,
  ...props
}: TourFrameProps & { dismissible?: boolean } = {}) => {
  const manager = createGuideManager({
    storage: memoryAdapter(),
    guides: [defineGuide({ id: "tour", steps: [first, second], dismissible })],
  });
  managers.push(manager);
  const { container } = render(
    <GuideRoot manager={manager}>
      <Target step={first} />
      <Target step={second} />
      <GuideSpotlight />
      <TourFrame {...props} />
    </GuideRoot>
  );
  await settle();
  act(() => {
    manager.start("tour");
  });
  await settle();
  const veil = () => container.querySelector("[data-slot='guide-spotlight']");
  return { manager, veil };
};

const click = async (element: Element) => {
  fireEvent.click(element);
  await settle();
};

const button = (name: string) => screen.getByRole("button", { name });

describe("TourFrame and GuideSpotlight", () => {
  it("walks through the steps, then completes the guide", async () => {
    const { manager, veil } = await setup();
    const frame = screen.getByRole("dialog", { name: "Title first" });
    expect(document.activeElement).toBe(frame);
    expect(screen.getByText("Step 1 of 2")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
    expect(veil()?.getAttribute("style")).toContain("clip-path");

    await click(button("Next"));
    expect(screen.getByRole("dialog", { name: "Title second" })).toBeDefined();
    await click(button("Previous"));
    expect(screen.getByText("Step 1 of 2")).toBeDefined();
    await click(button("Next"));
    await click(button("Finish"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(veil()).toBeNull();
    expect(manager.getState().records.tour?.status).toBe("completed");
  });

  it("is dismissed by Skip or by a click on the veil", async () => {
    const { manager, veil } = await setup();
    await click(button("Skip"));
    expect(manager.getState().records.tour?.status).toBe("dismissed");

    manager.resetRecord("tour");
    act(() => {
      manager.start("tour");
    });
    await settle();
    await click(veil() as Element);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(manager.getState().records.tour?.status).toBe("dismissed");
  });

  it("cannot be dismissed when the guide is not dismissible", async () => {
    const { veil } = await setup({ dismissible: false });
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    await click(veil() as Element);
    expect(screen.getByRole("dialog")).toBeDefined();
  });

  it("takes labels and hides the counter", async () => {
    await setup({ labels: { next: "Suivant" }, stepLabel: null });
    expect(button("Suivant")).toBeDefined();
    expect(screen.queryByText("Step 1 of 2")).toBeNull();
  });
});
