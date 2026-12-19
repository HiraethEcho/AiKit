# AiKit Pi extension audit · Pi 1.10.0

The four live packages are pi-toolkit, pi-asks, pi-board and pi-footer.
The other six are backups. Do not enable all ten together: pi-agents and
pi-toolkit both register /role, and the agent packages overlap.

## Audit and changes

| Directory | Finding and decision |
| --- | --- |
| pi-toolkit | Replace full prompt overrides with structured sections for roles, Terse, RTK, TOON, extra directories and the Pi documentation toggle. Use agent_settled for delayed completion notifications. Restore branch defaults. Show tool exposure. |
| pi-footer | Replace synchronous Git status with cached asynchronous requests. Reuse usage totals by session leaf. Dispose the branch listener. |
| pi-asks | Supply required tool result details and correct the question schema and optional description types. |
| pi-board | Keep the JS model. Declare factory return types and remove a duplicate response field. |
| pi-pane | Fix active tool array access, readonly TUI renders, session initialization and custom event subscription. Share Git and session totals with the footer. |
| pi-agents | Preserve the base prompt for roles. Fix tool result and render state types. Prefer the toolkit's /role when both are available. |
| pi-context-mode | Use structured prompt contributions and after_provider_response. Store HTTP status, never response headers. Keep usage capture on turn_end. |
| pi-herdr-subagents | Use the SDK's typebox schema types. Keep the child session exit protocol separate from desktop notifications. |
| pi-ocgo | Keep. No compile or load errors. Provider calls were not exercised. |
| pi-tasks | Keep. No compile or load errors. External task clients were not exercised. |

Keep **../shared/metrics.ts** next to the extension directories. Neither pi-pane
nor pi-footer requires the other, but copying either directory alone is insufficient.

## Commands

- `/context`: Pi's current context estimate plus approximate prompt sections,
  active-branch messages, results and summaries. The current prompt reflects the
  last build; toggles apply on the next turn. Estimates exclude provider-specific
  overhead. Unknown usage is not zero.
- `/doctor`: Pi version, prompt API, visible command conflicts, session branch,
  saved tool selection, footer probe and optional executables. It cannot inspect
  private handlers in other extensions or prove all extensions are compatible.
- `/tools`: select active model tools. Codemode and deferred tools remain
  callable indirectly. This menu is not an access-control boundary.

## Repeat after a Pi upgrade

From the AiKit root, use `npm ci --prefix deploy --ignore-scripts` once and
`./aikit check` after upgrades. This runs the catalog tests too. For isolated
Pi checks without installing the repository's development dependencies:

Run from `harness/pi/extensions` with Node 26. Set PI_SDK to the installed
package directory that contains Pi's package.json and dist/. If Node can resolve
that package directly, omit PI_SDK. Install compiler dependencies outside the repo.

```sh
export PI_SDK=/absolute/path/to/node_modules/@earendil-works/pi-coding-agent
deps=$(mktemp -d)
npm install --prefix "$deps" --ignore-scripts --no-save typescript@5.9.3 @types/node@26
NODE_PATH="$deps/node_modules" node checks/check.mjs
node --test checks/extensions.test.mjs
python3 pi-board/scripts/test_board.py
```

The compiler checks extension TypeScript and resolves imported JS declarations.
It does not type-check JS internals, the board web client or dependency declarations.
The board suite uses temporary project copies, offline Pi and no browser.
The extension tests use Pi's loader and prompt builder in a temporary home. Each entry loads
independently. No model request, PR, subagent, or provider login is needed.
The test harness uses SDK internals, so verify their paths when Pi changes.
