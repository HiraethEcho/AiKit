import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, sdk } from "./sdk.mjs";
import { formatTokens, gitStatus, parseStatus, sessionUsage } from "../shared/metrics.ts";

// Run in a dedicated test process. Don't discover the user's extensions or settings.
const cwd = mkdtempSync(join(tmpdir(), "aikit-pi-test-"));
process.chdir(cwd);
process.env.HOME = cwd;
delete process.env.PI_SUBAGENT_SOCKET;
process.env.PI_CODING_AGENT_DIR = join(cwd, ".pi/agent");
mkdirSync(join(cwd, ".pi"));
writeFileSync(join(cwd, ".pi/settings.json"), JSON.stringify({
  agent: { tester: { mode: "primary", prompt: "PRIVATE ROLE" } },
}));
const { loadExtensions } = await import(join(sdk, "dist/core/extensions/loader.js"));
const { buildSystemPrompt, normalizeBuildSystemPromptOptions } = await import(join(sdk, "dist/core/system-prompt.js"));

async function load(...names) {
  const result = await loadExtensions(names.map(name => join(root, name)), cwd);
  assert.deepEqual(result.errors, []);
  assert.equal(result.extensions.length, names.length);
  return result;
}

test("all ten entries load independently without starting sessions", async () => {
  for (const name of ["agents", "asks", "board", "herdr-subagents", "ocgo", "pane", "tasks", "toolkit"]) {
    await load("pi-" + name + "/index.ts");
  }
  await load("pi-context-mode/extension.js");
  await load("pi-footer/footer.ts");
});

async function fixture() {
  const { extensions: [ext, footer], runtime } = await load("pi-toolkit/index.ts", "pi-footer/footer.ts");
  const branch = [], notices = [];
  let active = ["read"];
  const tools = ["direct", "model-only", "deferred", "codemode", "hidden"]
    .map((exposure, i) => ({ name: i ? "tool" + i : "read", exposure }));
  Object.assign(runtime, {
    appendEntry(customType, data) { branch.push({ type: "custom", customType, data }); },
    getActiveTools: () => active,
    setActiveTools: names => { active = names; },
    getAllTools: () => tools,
    getCommands: () => [...ext.commands.keys()].map(name => ({ name })),
    getThinkingLevel: () => "off",
  });
  const ctx = {
    cwd, mode: "tui", ui: {
      notify: message => { notices.push(message); }, setStatus() {}, onTerminalInput: () => () => {},
    },
    sessionManager: { getBranch: () => branch, getEntries: () => branch, getLeafId: () => null },
    getContextUsage: () => ({ tokens: null, percent: null, contextWindow: 8192 }),
    getSystemPromptOptions: () => ({ cwd }),
    getSystemPrompt: () => "<terse>\nPRIVATE PROMPT\n</terse>",
  };
  async function emit(type, data = {}, target = ext) {
    for (const handler of target.handlers.get(type) ?? []) {
      const result = await handler({ type, ...data }, ctx);
      if (type === "before_agent_start") assert.equal(result?.systemPrompt, undefined);
    }
  }
  const command = (name, args = "") => ext.commands.get(name).handler(args, ctx);
  await emit("session_start");
  return { ext, footer, ctx, branch, notices, emit, command, runtime };
}

test("structured role and Terse preserve base and foreign sections across toggles and branches", async () => {
  const { emit, command, branch } = await fixture();
  async function prompt() {
    const options = normalizeBuildSystemPromptOptions({ cwd, sections: { foreign: "KEEP" } });
    await emit("before_agent_start", { prompt: "hello", systemPromptOptions: options });
    return buildSystemPrompt(options);
  }
  await command("role", "tester");
  await command("terse", "ultra");
  const text = await prompt();
  for (const part of ["PRIVATE ROLE", "<terse>", "level: ultra", "KEEP", "<rules>"]) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /Pi documentation/);
  await command("pi-doc", "on");
  await command("terse", "off");
  assert.match(await prompt(), /Pi documentation/);
  assert.doesNotMatch(await prompt(), /<terse>/);
  branch.length = 0;
  await emit("session_tree");
  assert.match(await prompt(), /level: normal/);
  await command("role", "off");
  assert.doesNotMatch(await prompt(), /PRIVATE ROLE/);
  await emit("session_shutdown");
});

test("notifications wait for settlement and cancel on input, abort, off and shutdown", async t => {
  const { ext, emit, command } = await fixture();
  assert.equal(ext.handlers.has("agent_end"), false);
  assert.ok(ext.handlers.has("agent_settled"));
  const timers = t.mock.method(globalThis, "setTimeout", () => ({ unref() {} }));
  const cancel = t.mock.method(globalThis, "clearTimeout", () => {});
  await emit("agent_settled", { aborted: true });
  assert.equal(timers.mock.callCount(), 0);
  for (const action of ["input", "session_shutdown", "off"]) {
    await emit("agent_settled", { aborted: false });
    const timer = timers.mock.calls.at(-1).result;
    if (action === "off") await command("notify", "off");
    else await emit(action);
    assert.equal(cancel.mock.calls.at(-1).arguments[0], timer);
  }
  assert.equal(timers.mock.callCount(), 3);
});

test("diagnostics respect unknown context, indirect tools and footer disposal", async () => {
  const { ctx, emit, footer, command, notices } = await fixture();
  await command("context");
  assert.match(notices.at(-1), /unknown \/ 8,192/);
  assert.match(notices.at(-1), /terse: ~\d+/);
  assert.match(notices.at(-1), /2 indirect only/);
  assert.doesNotMatch(notices.at(-1), /PRIVATE/);
  let component, disposed = false;
  ctx.ui.setFooter = factory => {
    component = factory({ requestRender() {} }, { fg: (_c, s) => s }, {
      onBranchChange: () => () => { disposed = true; }, getExtensionStatuses: () => new Map(),
    });
  };
  await emit("session_start", {}, footer);
  await command("doctor");
  assert.match(notices.at(-1), /footer active/);
  assert.match(component.render(100).join(" "), /\?\/8.2k/);
  component.dispose();
  assert.ok(disposed);
  await command("doctor");
  assert.match(notices.at(-1), /footer not detected/);
});

test("tools distinguish indirect access and preserve newly registered tools", async () => {
  const { initTheme } = await import(join(sdk, "dist/modes/interactive/theme/theme.js"));
  initTheme("dark", false);
  const { ctx, branch, emit, runtime, command, notices } = await fixture();
  branch.push({ type: "custom", customType: "tools-config",
    data: { enabledTools: ["tool1", "tool4", "missing"], knownTools: ["tool1", "tool4"] } });
  await emit("session_tree");
  assert.deepEqual(runtime.getActiveTools(), ["tool1", "read"]);
  ctx.ui.custom = factory => {
    const ui = factory({ requestRender() {} }, { fg: (_, s) => s, bold: s => s }, {}, () => {});
    const text = ui.render(120).join("\n");
    assert.match(text, /model-only/);
    assert.match(text, /Codemode only/);
    assert.match(text, /deferred/);
    assert.doesNotMatch(text, /tool4/);
  };
  await command("tools");
  runtime.getCommands = () => ["role:1", "role:2"].map(name => ({ name, source: "extension" }));
  await command("doctor");
  assert.match(notices.at(-1), /Duplicate commands: role/);
  assert.match(notices.at(-1), /2 saved tools inactive/);
});

test("ask supports RPC choices, custom input and cancellation", async () => {
  const { extensions: [ext] } = await load("pi-asks/index.ts");
  const ask = ext.tools.get("ask").definition.execute;
  const q = { id: "one", prompt: "Choose", options: [{ label: "First", value: "a" }] };
  const ui = {
    select: async (_, choices) => choices[0],
    input: async () => "custom",
  };
  const run = (...questions) => ask("id", { questions }, undefined, undefined, { hasUI: true, mode: "rpc", ui });
  assert.equal((await run(q)).details.answers[0].value, "a");
  ui.select = async (_, choices) => choices.at(-1);
  assert.equal((await run(q)).details.answers[0].value, "custom");
  ui.select = async () => undefined;
  assert.equal((await run(q)).details.cancelled, true);
  await assert.rejects(run(q, q), /unique/);
});

test("ask TUI abort closes the dialog and invalidates cached lines on resize", async () => {
  const { extensions: [ext] } = await load("pi-asks/index.ts");
  const controller = new AbortController();
  const q = { id: "one", prompt: "Pick an option", options: [{ label: "Yes", value: "y" }] };
  const ui = { custom: factory => new Promise(resolve => {
    const view = factory({ requestRender() {} }, { fg: (_, s) => s, bold: s => s }, {}, resolve);
    assert.equal(view.render(60)[0].length, 60);
    assert.equal(view.render(32)[0].length, 32);
    controller.abort();
  }) };
  const result = await ext.tools.get("ask").definition.execute("id", { questions: [q] },
    controller.signal, undefined, { hasUI: true, mode: "tui", ui });
  assert.equal(result.details.cancelled, true);
});

test("pane restores inline renderer and fullscreen layout after resize", async () => {
  const wrapper = join(cwd, "pane-test.ts");
  writeFileSync(wrapper, `import { createSplitController } from ${JSON.stringify(join(root, "pi-pane/split.ts"))};
    export default pi => pi.registerCommand("test", {handler: () => createSplitController()});`);
  const { extensions: [ext], errors } = await loadExtensions([wrapper], cwd);
  assert.deepEqual(errors, []);
  const create = ext.commands.get("test").handler;
  const render = width => [String(width)];
  const tui = { terminal: { columns: 140 }, render, requestRender() {} };
  const pane = create();
  pane.show();
  pane.attach(tui);
  assert.deepEqual(tui.render(140), ["96"]);
  assert.deepEqual(tui.render(80), ["80"]);
  pane.hide();
  assert.equal(tui.render, render);
  pane.dispose();
  const rootComponent = { render, invalidate() {} };
  const fullscreen = { ...tui, [Symbol.for("@earendil-works/pi-tui/viewport")]: true,
    layoutRoot: rootComponent, setLayoutRoot(root) { this.layoutRoot = root; } };
  const split = create();
  split.show();
  split.attach(fullscreen, { render, invalidate() {} });
  const initial = fullscreen.layoutRoot;
  assert.notEqual(initial, rootComponent);
  split.setPaneWidth(56);
  assert.notEqual(fullscreen.layoutRoot, initial);
  assert.equal(fullscreen.render, render);
  split.hide();
  assert.equal(fullscreen.layoutRoot, rootComponent);
  split.dispose();
});

test("board saves privately, recovers a backup and rejects linked directories", async () => {
  const { saveState, loadState } = await import(join(root, "pi-board/shared/board-state.js"));
  const path = join(cwd, "state", "board.json");
  const state = { version: 1, items: [], annotations: [], appendix: "first" };
  assert.equal(saveState(state, path), true);
  assert.equal(saveState({ ...state, appendix: "second" }, path), true);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(statSync(path + ".bak").mode & 0o777, 0o600);
  writeFileSync(path, "invalid");
  assert.equal(loadState(path).state.appendix, "first");
  symlinkSync(join(cwd, "state"), join(cwd, "linked"), "dir");
  assert.equal(saveState(state, join(cwd, "linked", "board.json")), false);
});

test("shared status cache, Git parsing and aggregate cache hit rate", async () => {
  assert.equal(formatTokens(1200), "1.2k");
  assert.deepEqual(parseStatus("## main...origin/main [ahead 2, behind 1]\nMM a\n M b\n"), {
    branch: "main", ahead: 2, behind: 1, staged: 1, unstaged: 2,
  });
  const pending = gitStatus(cwd);
  assert.equal(gitStatus(cwd), pending);
  assert.deepEqual(await pending, parseStatus(""));
  const totals = sessionUsage([
    { type: "message", message: { role: "assistant", usage: { input: 10, cacheRead: 20, cost: { total: 0.1 } } } },
    { type: "usage", usage: { input: 10 } },
  ]);
  assert.equal(totals.hitPct, 50);
  assert.equal(totals.cost, 0.1);
});
