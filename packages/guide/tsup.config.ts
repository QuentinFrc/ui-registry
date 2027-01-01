import { defineConfig, type Options } from "tsup";

type Plugin = NonNullable<Options["plugins"]>[number];

const CLIENT_ENTRY = /(^|\/)(react|next|tanstack-router)\.js$/;

/**
 * `"use client"` on the React entries only: the vanilla entry (and the chunk
 * the entries share) stays usable from server code.
 */
const useClient: Plugin = {
  name: "use-client",
  renderChunk(code, chunk) {
    if (!CLIENT_ENTRY.test(chunk.path)) {
      return;
    }
    const map =
      typeof chunk.map === "string" ? JSON.parse(chunk.map) : chunk.map;
    // One line added on top: shift the mappings by one generated line.
    const shifted = map ? { ...map, mappings: `;${map.mappings}` } : map;
    return { code: `"use client";\n${code}`, map: shifted };
  },
};

export default defineConfig({
  entry: {
    index: "src/index.ts",
    react: "src/react/index.ts",
    next: "src/react/next.ts",
    "tanstack-router": "src/react/tanstack-router.ts",
  },
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  // Rollup tree shaking would drop the "use client" directive.
  treeshake: false,
  target: "es2022",
  external: ["react", "react-dom", "next", "@tanstack/react-router"],
  plugins: [useClient],
});
