import esbuild from "esbuild";
import path from "node:path";

await esbuild.build({
  entryPoints: ["preview/preview.ts"],
  bundle: true,
  outfile: "preview/preview.js",
  format: "iife",
  target: "es2022",
  platform: "browser",
  alias: {
    obsidian: path.resolve("preview/obsidian-shim.ts"),
  },
  logLevel: "info",
});
