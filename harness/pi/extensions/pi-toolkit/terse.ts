// ─── terse: three-level output style toggle ──────────────────────────
//
// Self-contained: the prompt text lives in this file, so the plugin works
// without any other path present. The long-form version of the same rules is
// the `terse` skill (modules/base/skills/terse/SKILL.md); edit rules in BOTH
// places, or they drift -- that drift is exactly what killed cave.ts and
// adhd.ts, whose embedded copies had lost sections of their skills.
//
// /terse                 -> toggle off <-> last level (resting: ultra)
// /terse off|normal|ultra -> set and pin a level
//
// off removes the rules from the system prompt entirely; injection happens
// per turn as a structured section, not a replacement system prompt.

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { AutocompleteItem } from "@earendil-works/pi-tui";

// Footer glyphs: icon only, no level word. Both codepoints already rendered in
// this user's footer as cave.ts (F0E7) and adhd.ts (EE9C); those modules are
// gone, so the glyphs are free.
//   normal -> EE9C (brain: reader-first, full sentences)
//   ultra  -> F0E7 (cave: compressed)
const LEVEL_ICON: Record<Exclude<TerseLevel, "off">, string> = {
  normal: "",
  ultra: " 󰦩",
};
const CONFIG_KEY = "terse-level";
const STATUS_KEY = "terse";

export type TerseLevel = "off" | "normal" | "ultra";

const LEVELS: readonly TerseLevel[] = ["off", "normal", "ultra"];

/** Level used when bare `/terse` turns terse back on. */
const RESTING: Exclude<TerseLevel, "off"> = "ultra";

// ─── shared: applies at every level ─────────────────────────────────

const SHARED = `## Never compress
Keep code, identifiers, literals, quotes, errors, outputs, paths, line numbers,
commands, flags, API/config names, commits, PRs and other external text exact.
Preserve facts, conditions, caveats, scope and real uncertainty. No token quota.

## Shape
- Start with an action or answer. No preamble, recap, filler, idioms, tangents or generic closer.
- Number steps, one action each. State progress, testable result and next step.
  Use available plan tools, one step active. Give estimates in explicit units.
- One thread. Rank lists; split after five. Fold user questions into the answer.
  Name extra issues once at the end. Errors: where, expected vs actual, cause, fix.
- End with one next action under two minutes when useful. For coding tasks,
  name skipped work or checks and relevant risks in the last one or two lines.
- Before sending, check first/last lines convey action and outcome. Verify steps
  and exact text survived. Remove empty hedges, unsolicited offers and repetition.

## Exceptions
- Explain fully with headers when asked. For options, rank 2–4 with trade-offs, best first.
- Confirm destructive actions first. Safety beats brevity.
- Ambiguous request: ask one question. After three failed fixes, stop, name the
  suspect assumption and ask one diagnostic question.
- Harness, user, project, skill and file-specific instructions override style.
  Follow required tool announcements. Never omit the answer to fit the style.`;

// ─── level: normal ──────────────────────────────────────────────────

const LEVEL_NORMAL = `## Level normal - Simplified Technical English

- Main clause first: subject and main verb before any qualifier.
- Sentence length: 20 words max for an instruction, 25 for description.
- One instruction per sentence. Do not join two with "and" or "then".
- Noun clusters: 3 words max stacked as modifiers; break the stack and name the
  relation.
- Voice: active. Passive only in description, when the actor is unknown or
  irrelevant.
- Tenses: infinitive, imperative, simple present, simple past, simple future.
  Past participle as adjective only. No present perfect, no past perfect, no
  compound auxiliary.
- "-ing" forms: only as a technical noun, or part of one.
- Hedging: no chains ("may have been caused by"). State it plain: "The cause is
  not confirmed."
- Terms: one term per concept, repeated. Define an uncommon term at first use.
  Never rotate synonyms.
- Ellipsis: keep subject, verb, and article explicit, even when the sentence
  reads longer.
- Paragraphs: one topic, 6 sentences max.
- Lists: number or bullet 3 or more steps or conditions.
- Prefer the plainest common word.

If the project has a CONTEXT.md, use its terms exactly, in the defined part of
speech, and never use a word an _Avoid_ line rejects. If it has none, do not
invent one.

### 中文（normal）

- 主动语态，短句，一次一指令（不串两个动作）。
- 主句在前：先给动作与对象，再给限定条件。
- 省字不省事实：条件、注意事项、范围一律保留。
- 首次出现的领域术语给一句定义。
- 不用链式限定词；不确定就单写一句"原因未确认。"`;

// ─── level: ultra ───────────────────────────────────────────────────

const LEVEL_ULTRA = `## Level ultra - maximum compression

Style for prose only. Everything under "Never compress" stays verbatim.

- Drop: articles (a/an/the), filler (just, really, basically, actually, simply),
  pleasantries (sure, certainly, of course, happy to), hedging, conjunctions,
  unnecessary pronouns including "you".
- Write plainly. No flowery adjectives, no needless adverbs, no formal phrasing.
- Short synonyms: big not "extensive", fix not "implement a solution for".
- One word when one word is enough.
- Fragments allowed. Pattern: "[thing] [action] [reason]. [next step]."
- Causality to arrows: X -> Y. Symbols: -> causes, + adds, - removes, ~
  modifies, therefore.
- Abbreviate prose words: fn, cfg, impl, deps, req, res, ctx, err, ret.
  Abbreviate consistently -- the same word always gets the same short form.
- Code symbols, function names, API names, config keys, error strings: never
  abbreviate.
- Show changes as diff lines (+ / - / ~) only. Never repeat unchanged code.
- Each statement is one atomic fact on its own line.
- No narration, no filler, no hedging.
- En dash, not em dash.
- Keep every numbered step, path, line number, flag, and command exactly as
  normal would write it. Compression shortens the words around them, never the
  step itself.
- Move one segment up to normal wording only for the clarity cases: irreversible
  or destructive confirmation, security warning, a step order a fragment could
  scramble, the first definition of a domain term, the reader asking to explain,
  compression itself creating ambiguity. Resume ultra after that segment.

### 中文（ultra）

- 弃填充词、客套、敷衍、不必要的人称代词（含"你"）。
- 连词改箭头：X -> Y。
- 缩写：DB / 配置 / 请求 / 响应 / 函数 / 实现 / 依赖。
- 单字可表则不用双字；同义句合并；每句一个原子事实。
- 省略主语，动作前置。句式："[动] [宾]。[原因->结果]。[下一步]。"
- 代码、函数名、API 名、路径、报错：永不缩写，永不改写。
- diff 只输出 + / - / ~。`;

const LEVEL_TEXT: Record<Exclude<TerseLevel, "off">, string> = {
  normal: LEVEL_NORMAL,
  ultra: LEVEL_ULTRA,
};

function isTerseLevel(value: unknown): value is TerseLevel {
  return typeof value === "string" && (LEVELS as readonly string[]).includes(value);
}

/** Assemble the injected block for one level. Pure; no I/O. */
export function buildPrompt(level: Exclude<TerseLevel, "off">): string {
  return [
    `# terse — active (level: ${level})`,
    "Keep this level until /terse off|normal|ultra. Apply only to prose.",
    SHARED,
    LEVEL_TEXT[level],
  ].join("\n\n");
}

export default function registerTerse(pi: ExtensionAPI, initialLevel?: TerseLevel) {
  // A typo in settings.json `toolkit.terse` must not silently disable injection.
  let level: TerseLevel = isTerseLevel(initialLevel) ? initialLevel : RESTING;
  let lastLevel: Exclude<TerseLevel, "off"> = RESTING;
  let activeUi: ExtensionContext["ui"] | null = null;

  function updateStatus(): void {
    activeUi?.setStatus(STATUS_KEY, level === "off" ? undefined : LEVEL_ICON[level]);
  }

  function persist(): void {
    pi.appendEntry(CONFIG_KEY, { level });
  }

  function apply(next: TerseLevel, ctx: ExtensionContext): void {
    level = next;
    if (next !== "off") lastLevel = next;
    persist();
    updateStatus();
    ctx.ui.notify(`terse: ${next}`, "info");
  }

  function restoreFromBranch(ctx: ExtensionContext): void {
    level = isTerseLevel(initialLevel) ? initialLevel : RESTING;
    lastLevel = level === "off" ? RESTING : level;
    const branch = ctx.sessionManager?.getBranch?.() ?? [];
    for (const entry of branch) {
      if (entry.type !== "custom" || entry.customType !== CONFIG_KEY) continue;
      const data = entry.data as { level?: unknown } | undefined;
      if (isTerseLevel(data?.level)) {
        level = data.level;
        if (level !== "off") lastLevel = level;
      }
    }
  }

  pi.registerCommand("terse", {
    description: "Output style level. Usage: /terse [off|normal|ultra]",
    getArgumentCompletions(argumentPrefix: string): AutocompleteItem[] | null {
      const p = (argumentPrefix ?? "").trim().toLowerCase();
      const items: AutocompleteItem[] = [];
      for (const value of LEVELS) {
        if (!p || value.startsWith(p)) {
          const hint =
            value === "off"
              ? "no injection"
              : value === "normal"
                ? "STE100, explicit sentences"
                : "maximum compression";
          items.push({ value, label: value, description: `terse: ${hint}` });
        }
      }
      return items.length > 0 ? items : null;
    },
    handler: async (args, ctx) => {
      const arg = (args ?? "").trim().toLowerCase();
      if (!arg) {
        apply(level === "off" ? lastLevel : "off", ctx);
        return;
      }
      if (!isTerseLevel(arg)) {
        ctx.ui.notify("Usage: /terse [off|normal|ultra]", "warning");
        return;
      }
      apply(arg, ctx);
    },
  });

  pi.on("session_start", async (_event, ctx) => {
    activeUi = ctx.ui;
    restoreFromBranch(ctx);
    updateStatus();
  });

  pi.on("session_tree", async (_event, ctx) => {
    restoreFromBranch(ctx);
    updateStatus();
  });

  pi.on("before_agent_start", async (event) => {
    if (level === "off") return undefined;
    event.systemPromptOptions.sections.terse = buildPrompt(level);
  });
}
