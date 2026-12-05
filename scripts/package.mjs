import { build } from "esbuild";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { builtinModules } from "node:module";

const root = process.cwd();
const outDir = path.join(root, "dist");
const pluginDir = path.join(outDir, "task-forest");

await rm(outDir, { recursive: true, force: true });

await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", ...builtinModules],
  format: "cjs",
  target: "es2022",
  platform: "browser",
  logLevel: "info",
  sourcemap: false,
  treeShaking: true,
  outfile: "main.js",
});

await mkdir(pluginDir, { recursive: true });
for (const file of ["main.js", "manifest.json", "styles.css", "LICENSE"]) {
  await cp(path.join(root, file), path.join(pluginDir, file));
}

const manifest = JSON.parse(
  await readFile(path.join(root, "manifest.json"), "utf8"),
);
const zipName = `task-forest-${manifest.version}.zip`;
execFileSync("zip", ["-r", zipName, "task-forest"], {
  cwd: outDir,
  stdio: "inherit",
});

console.log(`\n[task-forest] dist/task-forest/ and dist/${zipName} are ready.`);
