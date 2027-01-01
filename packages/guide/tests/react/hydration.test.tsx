// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { GuideRoot, useGuide } from "../../src/react/index.js";
import { createGuideStep } from "../../src/step.js";
import { memoryAdapter } from "../../src/storage.js";
import type { GuideManager } from "../../src/types.js";
import { createManager, settle, tour } from "./helpers.js";

const a = createGuideStep({ id: "a" });

const Status = () => {
  const { state } = useGuide();
  return <p>{state.records.tour?.status ?? "no record"}</p>;
};

const page = (manager: GuideManager) => (
  <GuideRoot manager={manager}>
    <Status />
  </GuideRoot>
);

it("hydrates the server markup, then shows the records already read", async () => {
  const guides = [tour([a])];
  const server = await createManager({ guides });
  const container = document.createElement("div");
  container.innerHTML = renderToString(page(server.manager));
  expect(container.textContent).toBe("no record");

  // In the browser, the storage is often read before React hydrates.
  const { manager } = await createManager({
    guides,
    storage: memoryAdapter({
      tour: { status: "completed", version: 1, updatedAt: 1 },
    }),
  });
  expect(manager.getState().records.tour?.status).toBe("completed");
  const onRecoverableError = vi.fn();
  const root = await act(() =>
    hydrateRoot(container, page(manager), { onRecoverableError })
  );
  await settle();
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(container.textContent).toBe("completed");
  act(() => root.unmount());
});
