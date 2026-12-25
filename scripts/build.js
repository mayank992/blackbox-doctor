// Build: compile TypeScript to dist/, then copy the vendored Betaflight parser
// (plain upstream JavaScript, not compiled) next to it.
import { execFileSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = fileURLToPath(new URL("..", import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
execFileSync(process.execPath, [tsc, "-p", root], { stdio: "inherit" });
cpSync(`${root}src/vendor/betaflight`, `${root}dist/src/vendor/betaflight`, {
  recursive: true,
  filter: (src) => !src.endsWith(".d.ts") && !src.endsWith(".md"),
});
console.log("Built to dist/");
