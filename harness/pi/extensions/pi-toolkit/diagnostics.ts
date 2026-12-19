import {
  buildSessionContext, estimateTokens, VERSION,
  type ExtensionAPI, type ExtensionCommandContext, type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { canExecute } from "./toggle.ts";

const count = (n: number) => n.toLocaleString("en-US");

function toolSummary(pi: ExtensionAPI) {
  const tools = pi.getAllTools();
  const active = new Set(pi.getActiveTools());
  const indirect = tools.filter(t => !active.has(t.name) &&
    (t.exposure === "codemode" || t.exposure === "deferred")).length;
  return `Tools: ${active.size} active · ${indirect} indirect only · ${tools.filter(t => t.exposure === "deferred").length} deferred total`;
}

export function contextReport(pi: ExtensionAPI, ctx: ExtensionContext) {
  const usage = ctx.getContextUsage();
  const used = usage?.tokens == null ? "unknown" : count(usage.tokens);
  const window = usage?.contextWindow ?? ctx.model?.contextWindow;
  const percent = usage?.percent == null ? "" : ` (${usage.percent.toFixed(1)}%)`;
  const prompt = ctx.getSystemPrompt();
  const lines = [
    `Context: ${used} / ${window ? count(window) : "unknown"}${percent}`,
    "Approximate tokens · categories may not sum to provider usage",
    `System prompt: ~${count(Math.ceil(prompt.length / 4))}`,
  ];
  // Only expose known labels and lengths. Never print section contents or arbitrary tags.
  for (const [, name, body] of prompt.matchAll(/^<(tools|rules|docs|addendum|project_context|skills|model|cwd|role|agent_role|terse|rtk|toon|additional_dirs|context_mode)>\n([\s\S]*?)\n<\/\1>$/gm)) {
    if (body.trim()) lines.push(`  ${name}: ~${count(Math.ceil(body.length / 4))}`);
  }
  let conversation = 0, results = 0, summaries = 0;
  // Replay only the current branch, honoring compaction and context edits.
  for (const message of buildSessionContext(ctx.sessionManager.getBranch()).messages) {
    if (message.role === "system") continue;
    const size = estimateTokens(message);
    if (message.role === "toolResult" || message.role === "bashExecution") results += size;
    else if (message.role === "compactionSummary" || message.role === "branchSummary") summaries += size;
    else conversation += size;
  }
  lines.push(`Conversation: ~${count(conversation)} · Tool results: ~${count(results)} · Summaries: ~${count(summaries)}`, toolSummary(pi));
  return lines.join("\n");
}

async function doctorReport(pi: ExtensionAPI, ctx: ExtensionCommandContext) {
  const checks = [`Pi ${VERSION} · ${ctx.mode}`];
  const options = ctx.getSystemPromptOptions?.();
  checks.push(options?.forceSystemPrompt !== undefined ? "! Base prompt is forced" :
    typeof options === "object" ? "✓ Structured prompt API" : "! Missing prompt options");
  // Pi resolves duplicate extension commands as name:1, name:2, ...
  const commands = pi.getCommands();
  const seen = new Set<string>(), duplicates = new Set<string>();
  for (const command of commands) {
    const name = command.source === "extension" ? command.name.replace(/:\d+$/, "") : command.name;
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  checks.push(duplicates.size ? "! Duplicate commands: " + [...duplicates].join(", ") :
    `✓ ${commands.length} visible commands · no visible duplicates`);
  const branch = ctx.sessionManager.getBranch();
  checks.push(`✓ Session branch readable · ${branch.length} entries`, toolSummary(pi));
  const saved = branch.findLast(e => e.type === "custom" && e.customType === "tools-config");
  if (saved?.type === "custom") {
    const selected = (saved.data as { enabledTools?: unknown } | undefined)?.enabledTools;
    const active = new Set(pi.getActiveTools());
    if (!Array.isArray(selected)) checks.push("! Invalid saved /tools state");
    else {
      const missing = selected.filter(name => !active.has(name)).length;
      checks.push(missing ? `! ${missing} saved tools inactive or unavailable` : "✓ Saved tool selection active");
    }
  }
  if (ctx.mode === "tui") {
    let active = false;
    const unsubscribe = pi.events.on("aikit:footer:active", () => { active = true; });
    try { pi.events.emit("aikit:footer:probe", undefined); } finally { unsubscribe(); }
    checks.push(active ? "✓ AiKit footer active" : "· AiKit footer not detected");
  }
  const probes = await Promise.all(["rtk", "git", "jq", "toon"].map(async name => {
    const ok = await canExecute(pi, name, ["--version"], 2000);
    return ok ? "✓ " + name : name + " unavailable";
  }));
  checks.push("Optional executables: " + probes.join(" · "));
  return checks.join("\n");
}

export default function registerDiagnostics(pi: ExtensionAPI) {
  pi.registerCommand("context", {
    description: "Inspect context usage and estimated token categories",
    handler: async (_args, ctx) => ctx.ui.notify(contextReport(pi, ctx), "info"),
  });
  pi.registerCommand("doctor", {
    description: "Check Pi session, commands, tools, footer and optional executables",
    handler: async (_args, ctx) => ctx.ui.notify(await doctorReport(pi, ctx), "info"),
  });
}
