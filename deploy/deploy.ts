#!/usr/bin/env node
// Node 22.18+, Bun, or tsx. Keep argv intact, including paths with spaces.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args.length === 0 || args[0] === "deploy") {
  args.splice(0, 1, "tui", "--picker", "line");
}
const core = fileURLToPath(new URL("./deploy.py", import.meta.url));
const result = spawnSync("python3", ["-B", core, ...args], { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
