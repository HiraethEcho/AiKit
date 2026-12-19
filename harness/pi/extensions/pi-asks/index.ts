import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Text, Editor, Key, matchesKey, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { Type, type Static } from "typebox";
import { getBus, Events } from "./bus.js";
import { scheduleAskNotify, cancelAskNotify } from "./notify.js";
import { connect } from "node:net";
import { randomUUID } from "node:crypto";

// ── Types ────────────────────────────────────────────────────────────────

interface Question {
  id: string;
  label: string;
  prompt: string;
  description?: string;
  options: Array<{ value: string; label: string; description?: string }>;
  allowOther: boolean;
  recommended?: number;
}

interface Answer {
  id: string;
  value: string;
  label: string;
  wasCustom: boolean;
  index?: number;
}

interface AskResult {
  questions: Question[];
  answers: Answer[];
  cancelled: boolean;
  note?: string;
}

// ── Schema ────────────────────────────────────────────────────────────────

const OptionItem = Type.Object({
  value: Type.String({ description: "Value returned when selected" }),
  label: Type.String({ description: "Display label" }),
  description: Type.Optional(Type.String()),
});

const QuestionItem = Type.Object({
  id: Type.String({ description: "Unique id" }),
  label: Type.Optional(Type.String({ description: "Tab label (defaults to Q1, Q2…)" })),
  prompt: Type.String({ description: "Question text" }),
  description: Type.Optional(Type.String({ description: "Markdown/plain context" })),
  options: Type.Array(OptionItem, { description: "Options", minItems: 1 }),
  allowOther: Type.Optional(Type.Boolean({ description: "Allow custom input (default true)" })),
  recommended: Type.Optional(Type.Number({ description: "0-indexed recommended option" })),
});

const AskParams = Type.Object({
  questions: Type.Array(QuestionItem, { description: "Questions to ask", minItems: 1 }),
});

type AskParamsT = Static<typeof AskParams>;

// ── Default export ────────────────────────────────────────────────────────

export default function (pi: ExtensionAPI): void {
  const unsubscribes: Array<() => void> = [];
  let currentCtx: ExtensionContext | undefined;

  pi.on("session_start", (_e, ctx: ExtensionContext) => { currentCtx = ctx; });
  pi.on("turn_start", (_e, ctx: ExtensionContext) => { currentCtx = ctx; });

  // Bus: handle subagent ask requests
  unsubscribes.push(getBus().on(Events.ASK_REQUEST, async (payload: unknown) => {
    const data = payload as { source: string; requestId: string; questions: Question[] };
    if (currentCtx?.mode !== "tui" || !data.questions?.length) return;
    const result = await runAskUIWithNotify(currentCtx, data.questions);
    getBus().emit(Events.ASK_RESPONSE, {
      requestId: data.requestId,
      cancelled: result.cancelled,
      note: result.note,
      results: result.answers.map(a => ({
        id: a.id,
        value: a.value,
        label: a.label,
        wasCustom: a.wasCustom,
        index: a.index,
        selectedOptions: a.wasCustom ? [] : [a.value],
        customInput: a.wasCustom ? a.value : undefined,
      })),
    });
  }));

  pi.on("session_shutdown", () => {
    cancelAskNotify();
    currentCtx = undefined;
    unsubscribes.forEach(fn => fn());
    unsubscribes.length = 0;
  });

  // Register ask tool
  pi.registerTool<typeof AskParams, Omit<AskResult, "questions"> & { questions?: Question[] } | undefined>({
    name: "ask",
    label: "Ask",
    description:
      "Ask the user one or more questions. Use for clarifying requirements, getting preferences, or confirming decisions. Shows a TUI list for single questions or tabbed interface for multiple.",
    parameters: AskParams,

    async execute(_id: string, params: AskParamsT, signal, _onUpdate, ctx: ExtensionContext) {
      if (signal?.aborted) throw new Error("Question cancelled");
      if (new Set(params.questions.map(q => q.id)).size !== params.questions.length) {
        throw new Error("Question IDs must be unique");
      }
      if (!ctx.hasUI || (ctx.mode === "rpc" && process.env.PI_SUBAGENT_SOCKET)) {
        // Headless: connect via socket (subagent path)
        const requestId = randomUUID();
        const socketPath = process.env.PI_SUBAGENT_SOCKET;
        if (!socketPath) {
          return { content: [{ type: "text" as const, text: "No UI available and no socket bridge" }], isError: true, details: undefined };
        }
        const response = await askViaSocket(socketPath, requestId, params.questions, signal);
        if (response.cancelled) {
          return { content: [{ type: "text" as const, text: "User cancelled." }], details: { answers: [], cancelled: true } };
        }
        const lines = response.answers.map(a => `${a.id}: ${a.label}`);
        if (response.note) lines.push(`Note: ${response.note}`);
        return { content: [{ type: "text" as const, text: lines.join("\n") }], details: { answers: response.answers, cancelled: false, ...(response.note ? { note: response.note } : {}) } };
      }

      // Interactive modes
      if (params.questions.length === 0) {
        return { content: [{ type: "text" as const, text: "No questions provided" }], isError: true, details: undefined };
      }

      const questions: Question[] = params.questions.map((q, i) => ({
        ...q,
        label: q.label || `Q${i + 1}`,
        allowOther: q.allowOther !== false,
      }));

      const result = ctx.mode === "rpc"
        ? await askRpc(ctx, questions, signal)
        : await runAskUIWithNotify(ctx, questions, signal);
      if (result.cancelled) {
        return { content: [{ type: "text" as const, text: "User cancelled." }], details: result };
      }
      const lines = result.answers.map(a => {
        const ql = questions.find(q => q.id === a.id)?.label || a.id;
        return a.wasCustom ? `${ql}: user wrote: ${a.label}` : `${ql}: ${a.index}. ${a.label}`;
      });
      if (result.note) lines.push(`Note: ${result.note}`);
      return { content: [{ type: "text" as const, text: lines.join("\n") }], details: result };
    },

    renderCall(args, theme) {
      const qs = args?.questions ?? [];
      let text = theme.fg("toolTitle", theme.bold("ask "));
      text += theme.fg("muted", `${qs.length} question${qs.length !== 1 ? "s" : ""}`);
      return new Text(text, 0, 0);
    },

    renderResult(result, _options, theme) {
      const details = result?.details;
      if (!details) {
        const first = result.content[0];
        return new Text(first?.type === "text" ? first.text : "", 0, 0);
      }
      if (details.cancelled) return new Text(theme.fg("warning", "Cancelled"), 0, 0);
      const lines = details.answers.map(a =>
        `${theme.fg("success", "✓ ")}${theme.fg("accent", a.id)}: ${a.wasCustom ? theme.fg("muted", "(wrote) ") + a.label : `${a.index}. ${a.label}`}`
      );
      if (details.note) lines.push(`${theme.fg("muted", "Note: ")}${theme.fg("accent", details.note)}`);
      return new Text(lines.join("\n"), 0, 0);
    },
  });
}

// RPC supports native dialogs but not custom terminal components.
async function askRpc(ctx: ExtensionContext, questions: Question[], signal?: AbortSignal): Promise<AskResult> {
  const answers: Answer[] = [];
  const cancelled = { questions, answers: [], cancelled: true };
  for (const q of questions) {
    const title = [q.prompt, q.description].filter(Boolean).join("\n");
    const choices = q.options.map((o, i) =>
      `${i + 1}. ${o.label}${i === q.recommended ? " (Recommended)" : ""}${o.description ? ": " + o.description : ""}`);
    if (q.allowOther) choices.push("Type something.");
    const choice = await ctx.ui.select(title, choices, { signal });
    if (choice === undefined || signal?.aborted) return cancelled;
    const i = choices.indexOf(choice);
    if (i < 0) return cancelled;
    const option = q.options[i];
    if (option) {
      answers.push({ id: q.id, value: option.value, label: option.label, index: i + 1, wasCustom: false });
    } else {
      const value = await ctx.ui.input(q.prompt, "", { signal });
      if (!value?.trim() || signal?.aborted) return cancelled;
      answers.push({ id: q.id, value, label: value, wasCustom: true });
    }
  }
  return { questions, answers, cancelled: false };
}

// ── TUI helper ────────────────────────────────────────────────────────────

/**
 * Wrap the ask UI with a delayed desktop notification: the user is pinged when
 * a question waits for input, and the pending notification is dropped as soon
 * as the UI closes (answered or cancelled).
 */
async function runAskUIWithNotify(ctx: ExtensionContext, questions: Question[], signal?: AbortSignal): Promise<AskResult> {
  scheduleAskNotify("Pi", askNotifyBody(questions));
  try {
    return await runAskUI(ctx, questions, signal);
  } finally {
    cancelAskNotify();
  }
}

function askNotifyBody(questions: Question[]): string {
  const first = (questions[0]?.prompt ?? "").replace(/[\s\x00-\x1f\x7f-\x9f]+/g, " ").trim();
  const body = first.length > 120 ? `${first.slice(0, 117)}…` : first;
  const text = body || "A question needs your answer";
  return questions.length > 1 ? `${questions.length} questions: ${text}` : text;
}

async function runAskUI(ctx: ExtensionContext, questions: Question[], signal?: AbortSignal): Promise<AskResult> {
  const isMulti = questions.length > 1;
  const totalTabs = questions.length + 1; // + Submit

  return ctx.ui.custom<AskResult>((tui, theme, _kb, done) => {
    let currentTab = 0;
    let optionIndex = 0;
    let inputMode = false;
    let inputQuestionId: string | null = null;
    let cachedLines: string[] | undefined;
    let cachedWidth = 0;
    const answers = new Map<string, Answer>();
    let note = "";
    let confirmCancel = false;

    const editorTheme = {
      borderColor: (s: string) => theme.fg("accent", s),
      selectList: {
        selectedPrefix: (t: string) => theme.fg("accent", t),
        selectedText: (t: string) => theme.fg("accent", t),
        description: (t: string) => theme.fg("muted", t),
        scrollInfo: (t: string) => theme.fg("dim", t),
        noMatch: (t: string) => theme.fg("warning", t),
      },
    };
    const editor = new Editor(tui, editorTheme);

    function refresh() { cachedLines = undefined; tui.requestRender(); }

    let closed = false;
    const abort = () => submit(true);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) queueMicrotask(abort);

    function submit(cancelled: boolean) {
      if (closed) return;
      closed = true;
      signal?.removeEventListener("abort", abort);
      done({ questions, answers: Array.from(answers.values()), cancelled, note: note.trim() || undefined });
    }

    function currentQuestion() { return questions[currentTab]; }

    function currentOptions() {
      const q = currentQuestion();
      if (!q) return [];
      const opts = q.options.map(o => ({ ...o, isOther: false }));
      if (q.allowOther) opts.push({ value: "__other__", label: "Type something.", description: undefined, isOther: true });
      return opts;
    }

    function allAnswered() { return questions.every(q => answers.has(q.id)); }

    function goTab(index: number) {
      currentTab = ((index % totalTabs) + totalTabs) % totalTabs;
      optionIndex = 0;
      confirmCancel = false;
      if (currentTab === questions.length) {
        // Submit tab: wait for optional append note by default.
        inputMode = true;
        inputQuestionId = "__note__";
        editor.setText(note);
      } else {
        inputMode = false;
        inputQuestionId = null;
      }
      refresh();
    }

    function advanceAfterAnswer() {
      if (currentTab < questions.length - 1) goTab(currentTab + 1);
      else goTab(questions.length);
    }

    editor.onSubmit = (value) => {
      if (!inputQuestionId) return;
      if (inputQuestionId === "__note__") {
        note = value.trim();
        inputMode = false;
        inputQuestionId = null;
        editor.setText("");
        if (!allAnswered()) {
          const idx = questions.findIndex(q => !answers.has(q.id));
          goTab(idx >= 0 ? idx : questions.length - 1);
          return;
        }
        // Enter always submits: empty note → plain, non-empty → note appended.
        submit(false);
        return;
      }
      const trimmed = value.trim() || "(no response)";
      answers.set(inputQuestionId, { id: inputQuestionId, value: trimmed, label: trimmed, wasCustom: true });
      inputMode = false;
      inputQuestionId = null;
      editor.setText("");
      if (!isMulti) { submit(false); return; } // single-question custom answer → submit directly
      advanceAfterAnswer();
    };

    function handleInput(data: string) {
      if (matchesKey(data, "ctrl+c")) return abort();
      if (inputMode) {
        if (matchesKey(data, Key.escape)) {
          if (inputQuestionId === "__note__") {
            note = editor.getText().trim(); // keep draft
            goTab(questions.length - 1); // back to last question
          } else { inputMode = false; inputQuestionId = null; editor.setText(""); refresh(); }
          return;
        }
        editor.handleInput(data); refresh(); return;
      }
      const q = currentQuestion();
      const opts = currentOptions();

      if (!matchesKey(data, Key.escape)) confirmCancel = false;

      if (isMulti) {
        if (matchesKey(data, Key.tab) || matchesKey(data, Key.right)) { goTab(currentTab + 1); return; }
        if (matchesKey(data, Key.shift("tab")) || matchesKey(data, Key.left)) { goTab(currentTab - 1); return; }
      }
      if (matchesKey(data, Key.up)) { optionIndex = Math.max(0, optionIndex - 1); refresh(); return; }
      if (matchesKey(data, Key.down)) { optionIndex = Math.min(opts.length - 1, optionIndex + 1); refresh(); return; }
      if (matchesKey(data, Key.enter) && q) {
        const opt = opts[optionIndex];
        if (!opt) return;
        if (opt.isOther) { inputMode = true; inputQuestionId = q.id; editor.setText(""); refresh(); return; }
        answers.set(q.id, { id: q.id, value: opt.value, label: opt.label, wasCustom: false, index: optionIndex + 1 });
        advanceAfterAnswer(); return;
      }
      if (matchesKey(data, Key.escape)) {
        if (confirmCancel) submit(true);
        else { confirmCancel = true; refresh(); }
      }
    }

    function render(width: number): string[] {
      if (cachedLines && cachedWidth === width) return cachedLines;
      cachedWidth = width;
      const lines: string[] = [];
      const rw = Math.max(1, width);
      const q = currentQuestion();
      const opts = currentOptions();

      function addW(t: string) { lines.push(...wrapTextWithAnsi(t, rw)); }
      function addWP(prefix: string, text: string) {
        const pw = visibleWidth(prefix);
        if (pw >= rw) { addW(prefix + text); return; }
        const wrapped = wrapTextWithAnsi(text, rw - pw);
        const cp = " ".repeat(pw);
        for (let i = 0; i < wrapped.length; i++) lines.push(`${i === 0 ? prefix : cp}${wrapped[i]}`);
      }

      lines.push(theme.fg("accent", "─".repeat(rw)));

      if (isMulti) {
        const tabs: string[] = ["← "];
        for (let i = 0; i < questions.length; i++) {
          const active = i === currentTab;
          const answered = answers.has(questions[i].id);
          const box = answered ? "●" : "○";
          const color = answered ? "success" : "muted";
          const text = ` ${box} ${questions[i].label} `;
          tabs.push(`${active ? theme.bg("selectedBg", theme.fg("text", text)) : theme.fg(color, text)} `);
        }
        const canSubmit = allAnswered();
        const isSubmit = currentTab === questions.length;
        const st = " ✓ Submit ";
        tabs.push(isSubmit ? theme.bg("selectedBg", theme.fg("text", st)) : theme.fg(canSubmit ? "success" : "dim", st));
        tabs.push(" →");
        addWP(" ", tabs.join(""));
        lines.push("");
      }

      if (inputMode && q) {
        addWP(" ", theme.fg("text", q.prompt));
        lines.push("");
        for (let i = 0; i < opts.length; i++) {
          const sel = i === optionIndex;
          const prefix = sel ? theme.fg("accent", "> ") : "  ";
          addWP(prefix, theme.fg(sel ? "accent" : "text", `${i + 1}. ${opts[i].label}${opts[i].isOther ? " ✎" : ""}`));
        }
        lines.push("");
        addWP(" ", theme.fg("muted", "Your answer:"));
        for (const line of editor.render(Math.max(1, rw - 2))) lines.push(` ${line}`);
        lines.push("");
        addWP(" ", theme.fg("dim", "Enter to submit • Esc to cancel"));
      } else if (currentTab === questions.length) {
        // Submit tab: note editor open by default; Enter submits.
        addWP(" ", theme.fg("accent", theme.bold("Ready to submit")));
        lines.push("");
        for (const question of questions) {
          const a = answers.get(question.id);
          if (a) {
            const prefix = a.wasCustom ? "(wrote) " : "";
            addWP(" ", `${theme.fg("muted", `${question.label}: `)}${theme.fg("text", prefix + a.label)}`);
          }
        }
        lines.push("");
        if (inputMode && inputQuestionId === "__note__") {
          addWP(" ", theme.fg("muted", "Append a note (optional):"));
          lines.push("");
          for (const line of editor.render(Math.max(1, rw - 2))) lines.push(` ${line}`);
          lines.push("");
          addWP(" ", theme.fg("dim", allAnswered() ? "Enter to submit (empty = just submit) • Esc to back" : "Answer all questions first • Esc to back"));
        } else if (allAnswered()) {
          addWP(" ", theme.fg("success", "Enter to submit"));
        } else {
          addWP(" ", theme.fg("warning", "Unanswered questions"));
        }
      } else if (q) {
        addWP(" ", theme.fg("text", q.prompt));
        if (q.description) { lines.push(""); addWP(" ", theme.fg("muted", q.description)); }
        lines.push("");
        for (let i = 0; i < opts.length; i++) {
          const sel = i === optionIndex;
          const prefix = sel ? theme.fg("accent", "> ") : "  ";
          let label = `${i + 1}. ${opts[i].label}`;
          if (q.recommended === i) label += " " + theme.fg("success", "(Recommended)");
          addWP(prefix, theme.fg(sel ? "accent" : "text", label));
          const description = opts[i].description;
          if (description) addWP("     ", theme.fg("muted", description));
        }
      }

      lines.push("");
      if (!inputMode) {
        addWP(" ", theme.fg("dim", (isMulti ? "Tab/←→ navigate • ↑↓ select • Enter confirm • Esc cancel" : "↑↓ navigate • Enter select • Esc cancel")));
        if (confirmCancel) addWP(" ", theme.fg("warning", "Press Esc again to cancel • any other key to continue"));
      }
      lines.push(theme.fg("accent", "─".repeat(rw)));

      cachedLines = lines;
      return lines;
    }

    return {
      render, handleInput,
      invalidate() { cachedLines = undefined; editor.invalidate(); },
      dispose() { signal?.removeEventListener("abort", abort); },
    };
  });
}

// ── Socket bridge (headless subagent path) ─────────────────────────────────

async function askViaSocket(socketPath: string, requestId: string, questions: Static<typeof QuestionItem>[], signal?: AbortSignal): Promise<{ cancelled: boolean; answers: Answer[]; note?: string }> {
  return new Promise<{ cancelled: boolean; answers: Answer[]; note?: string }>((resolve) => {
    let resolved = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = () => finish({ cancelled: true, answers: [] });
    function finish(result: Pick<AskResult, "cancelled" | "answers" | "note">) {
      if (resolved) return;
      resolved = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      socket.destroy();
      resolve(result);
    }
    const socket = connect(socketPath, () => {
      socket.write(JSON.stringify({ type: "ask_request", requestId, questions }) + "\n");
    });
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) return abort();
    let buf = "";
    socket.setEncoding("utf8");
    socket.on("data", (data: string) => {
      buf += data;
      if (buf.length > 1_048_576) return abort();
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        try {
          const msg = JSON.parse(line);
          if (msg.type === "ask_response" && msg.requestId === requestId) {
            if (!Array.isArray(msg.results)) return abort();
            finish({ cancelled: msg.cancelled, answers: msg.results, ...(msg.note ? { note: msg.note } : {}) });
          }
        } catch { /* ignore */ }
      }
    });
    socket.on("error", abort);
    socket.on("close", abort);
    timer = setTimeout(abort, 5 * 60 * 1000);
    timer.unref();
  });
}
