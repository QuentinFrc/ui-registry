// With its extension: `next` has no `exports`, and Node needs it in ESM.
import { usePathname, useRouter } from "next/navigation.js";
import type { GuideRouter } from "../types.js";

/**
 * The Next.js App Router, for `GuideRoot`:
 *
 * ```tsx
 * <GuideRoot manager={guides} router={useGuideRouter()}>
 * ```
 */
export const useGuideRouter = (): GuideRouter => {
  const router = useRouter();
  const pathname = usePathname();
  return { navigate: (path) => router.push(path), pathname };
};
