import { useLocation, useRouter } from "@tanstack/react-router";
import type { GuideRouter } from "../types.js";

/**
 * TanStack Router, for `GuideRoot`, rendered inside the `RouterProvider` (in
 * the root route):
 *
 * ```tsx
 * <GuideRoot manager={guides} router={useGuideRouter()}>
 * ```
 *
 * With a `basepath`, the routes of the guides are written without it.
 */
export const useGuideRouter = (): GuideRouter => {
  const router = useRouter();
  const pathname = useLocation({ select: (location) => location.pathname });
  // `href` and not `to`: the path may hold a query and a hash.
  return { navigate: (path) => router.navigate({ href: path }), pathname };
};
