import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { highlightCode } from "@repo/ui/lib/highlighter";
import { GuideDemo } from "@/components/demos/guide-demo";
import { ComponentPreviewTabs } from "./component-preview-tabs";

const DEMO_FILE = resolve(process.cwd(), "src/components/demos/guide-demo.tsx");
// The demo imports the registry sources; once installed they live here.
const REGISTRY_IMPORT = /"@registry\/guide\/registry\/base-nova\/guide\//g;
const INSTALLED_IMPORT = '"@/components/';
const TRAILING_NEWLINE = /\n$/;

/** The live guide demo, with its source underneath. */
export async function GuideDemoPreview() {
  const code = readFileSync(DEMO_FILE, "utf-8")
    .replace(REGISTRY_IMPORT, INSTALLED_IMPORT)
    .replace(TRAILING_NEWLINE, "");
  const lines = (await highlightCode(code, "tsx")) ?? code.split("\n");

  return (
    <ComponentPreviewTabs
      code={code}
      lines={lines}
      preview={<GuideDemo />}
      title="guide-demo.tsx"
    />
  );
}
