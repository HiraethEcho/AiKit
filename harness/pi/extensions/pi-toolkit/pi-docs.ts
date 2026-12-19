// ─── pi-docs: toggle Pi documentation block in system prompt ────────────────

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerToggle } from "./toggle.ts";

const PI_DOCS_ICON = "\u{F02D}";

export default function registerPiDocs(pi: ExtensionAPI, initialEnabled?: boolean) {
  const t = registerToggle(pi, {
    command: "pi-doc",
    description: "Toggle Pi documentation in system prompt on/off. Usage: /pi-doc [on|off]",
    configKey: "pidocs-config",
    statusKey: "pi-doc",
    icon: PI_DOCS_ICON,
    defaultEnabled: false,
    label: "Pi documentation",
    suffix: " Will take effect on next turn.",
  }, initialEnabled);

  // ── System prompt injection ───────────────────────────────────────
  pi.on("before_agent_start", async (event) => {
    // Pi ignores empty strings when overriding its built-in docs section.
    if (!t.isEnabled() && !event.systemPromptOptions.customPrompt) {
      event.systemPromptOptions.sections.docs = " ";
    }
  });
}
