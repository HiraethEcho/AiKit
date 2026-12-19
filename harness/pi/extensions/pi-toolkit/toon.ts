// ─── toon: JSON/TOON token-optimization guidance for pi-toolkit ────────────
//
// Injects a system-prompt nudge teaching the model to run JSON through
// `jq` (query/reshape) and `toon` (compress for context), and to convert
// back to JSON only when a strict contract requires it.
//
// The nudge is only injected when the user prompt mentions JSON or a
// related token (json, jsonl, ndjson, jq, toon, openapi, swagger).
//
// Requires: jq and toon on PATH.
//   jq:   sudo apt install jq  or  brew install jq
//   toon: npm i -g @toon-format/cli

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerToggle, canExecute } from "./toggle.ts";

const TOON_ICON = "\u{F05C0}";

// ── System prompt ──────────────────────────────────────────────────────────

const TOON_SYSTEM_PROMPT = `For dense JSON, select only necessary fields with jq. Use toon for flat objects
or uniform rows (jq '.items' data.json | toon --stats). Decode with toon -d.
Keep JSON for deep, irregular or nested arrays, strict parsers and verbatim API/storage contracts.`;

// ── Prompt relevance gate ──────────────────────────────────────────────────

const JSON_TRIGGERS = [
  "json",
  "jsonl",
  "ndjson",
  "jq",
  "toon",
  "openapi",
  "swagger",
] as const;

const JSON_TRIGGER_RE = new RegExp(`\\b(${JSON_TRIGGERS.join("|")})\\b`, "i");

/**
 * True when the user prompt mentions JSON (or a related token), so the
 * jq+TOON guidance is only injected when actually relevant. Case-insensitive
 * and word-bounded ("JSON", "Json", "json" all match; "adjust" does not).
 */
export function mentionsJson(prompt: string | undefined | null): boolean {
  if (!prompt) return false;
  return JSON_TRIGGER_RE.test(prompt);
}

// ── Registration ───────────────────────────────────────────────────────────

export default function registerToon(
  pi: ExtensionAPI,
  initialEnabled?: boolean,
) {
  let jqAvailable: boolean | null = null;
  let toonAvailable: boolean | null = null;

  const t = registerToggle(
    pi,
    {
      command: "toon",
      description: "Toggle JSON/TOON guidance on/off. Usage: /toon [on|off]",
      configKey: "toon-config",
      statusKey: "toon",
      icon: TOON_ICON,
      defaultEnabled: false,
      label: "JSON/TOON guidance",
      isActive: (enabled) =>
        enabled && jqAvailable !== false && toonAvailable !== false,
    },
    initialEnabled,
  );

  // ── System prompt injection (gated on JSON mentions) ──────────────────
  pi.on("before_agent_start", async (event, ctx) => {
    if (!t.isEnabled()) return undefined;
    if (!("prompt" in event) || !mentionsJson(event.prompt)) return undefined;

    // Probe once on first JSON-relevant prompt.
    if (jqAvailable === null || toonAvailable === null) {
      [jqAvailable, toonAvailable] = await Promise.all([
        canExecute(pi, "jq", ["--version"]),
        canExecute(pi, "toon", ["--version"]),
      ]);
      if (!jqAvailable)
        ctx.ui.notify(
          "jq not found — JSON/TOON guidance disabled. Install: sudo apt install jq  or  brew install jq",
          "warning",
        );
      if (!toonAvailable)
        ctx.ui.notify(
          "toon not found — JSON/TOON guidance disabled. Install: bun add -g @toon-format/cli  or  npm i -g @toon-format/cli",
          "warning",
        );
    }

    t.refreshStatus();
    if (jqAvailable === false || toonAvailable === false) return undefined;
    event.systemPromptOptions.sections.toon = TOON_SYSTEM_PROMPT;
  });
}
