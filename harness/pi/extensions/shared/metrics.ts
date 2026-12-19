import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

function finite(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

export function formatTokens(count: number): string {
  const safe = Math.max(0, finite(count));
  if (safe < 1000) return safe.toString();
  if (safe < 10000) return (safe / 1000).toFixed(1) + "k";
  if (safe < 1000000) return Math.round(safe / 1000) + "k";
  if (safe < 10000000) return (safe / 1000000).toFixed(1) + "M";
  return Math.round(safe / 1000000) + "M";
}

export function sessionUsage(entries: readonly SessionEntry[]) {
  let input = 0, output = 0, cacheRead = 0, cacheWrite = 0, cost = 0;
  let available = false, costAvailable = false;
  for (const entry of entries) {
    const usage = entry.type === "message"
      ? (entry.message.role === "assistant" || entry.message.role === "toolResult" ? entry.message.usage : undefined)
      : entry.type === "usage" || entry.type === "compaction" || entry.type === "branch_summary" ? entry.usage : undefined;
    if (!usage) continue;
    available = true;
    input += finite(usage.input);
    output += finite(usage.output);
    cacheRead += finite(usage.cacheRead);
    cacheWrite += finite(usage.cacheWrite);
    if (Number.isFinite(usage.cost?.total)) {
      costAvailable = true;
      cost += usage.cost.total;
    }
  }
  const prompt = input + cacheRead + cacheWrite;
  return { input, output, cacheRead, cacheWrite, cost, available, costAvailable,
    hitPct: prompt ? cacheRead * 100 / prompt : undefined, hasCache: cacheRead + cacheWrite > 0 };
}

export function parseStatus(output: string) {
  const [header, ...files] = output.split("\n");
  const branch = header.startsWith("## ") ? header.slice(3).split("...")[0].trim() : "";
  const ahead = Number(header.match(/ahead\s+(\d+)/)?.[1] ?? 0);
  const behind = Number(header.match(/behind\s+(\d+)/)?.[1] ?? 0);
  let staged = 0, unstaged = 0;
  for (const file of files) {
    if (file.length < 3 || file.startsWith("??")) continue;
    if (file[0] !== " ") staged++;
    if (file[1] !== " ") unstaged++;
  }
  return { branch, staged, unstaged, ahead, behind };
}

const run = promisify(execFile);
// Coalesce simultaneous refreshes. Keep only the latest working directory.
let cache: { cwd: string; expires: number; result: Promise<ReturnType<typeof parseStatus>> } | undefined;
export function gitStatus(cwd: string) {
  if (cache?.cwd === cwd && cache.expires > Date.now()) return cache.result;
  const result = run("git", ["--no-optional-locks", "status", "--short", "--branch", "--untracked-files=no"],
    { cwd, timeout: 2000, encoding: "utf8" })
    .then(({ stdout }) => parseStatus(stdout), () => parseStatus(""));
  cache = { cwd, result, expires: Date.now() + 250 };
  return result;
}
