import type { CatalogMedia } from "@/lib/catalog";
import { PDF_DOCS_BASE } from "@/lib/pdf-docs";
import guidePackage from "../../../../packages/guide/package.json";
import pdfPackage from "../../../../packages/pdf/package.json";

/** One problem solved end to end: its library and its blocks together. */
export interface Pattern {
  description: string;
  /** Main entry point of the pattern (usually its docs). */
  href: string;
  media?: CatalogMedia;
  /** Package name, used by the code placeholder when there is no media. */
  name: string;
  slug: string;
  status: "alpha" | "beta" | "stable" | "planned";
  /** What the pattern lets you do, as a sentence. */
  title: string;
  /** Published version of the package; unset while it is not on npm. */
  version?: string;
}

/** `0.0.0` is the version of a package before its first release. */
const publishedVersion = ({ version }: { version: string }) =>
  version === "0.0.0" ? undefined : version;

export const patterns: readonly Pattern[] = [
  {
    slug: "pdf",
    name: "@ui-registries/pdf",
    title: "Make beautiful PDFs with React, Tailwind or inline CSS.",
    description:
      "React primitives and Tailwind classes for react-pdf, plus ready-made documents to copy in.",
    status: "alpha",
    version: publishedVersion(pdfPackage),
    href: PDF_DOCS_BASE,
    media: {
      kind: "pages",
      srcs: [
        "/previews/pdf/resume-1.png",
        "/previews/pdf/invoice-1.png",
        "/previews/pdf/report-1.png",
      ],
      alt: "Report, invoice and resume PDFs",
    },
  },
  {
    slug: "guide",
    name: "@ui-registries/guide",
    title: "Walk users through your app with guided tours.",
    description:
      "Anchored steps and tours that cross pages. Headless core, shadcn UI.",
    status: "alpha",
    version: publishedVersion(guidePackage),
    href: "/packages/guide",
  },
] as const;
