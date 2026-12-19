# pi-footer

A standalone [pi](https://pi.dev) footer extension — split out of `pi-toolkit`
so it can be enabled/disabled independently.

Renders a two-line status footer in TUI mode:

- **top** — `provider · model`, context usage bar (`NN%/win`), cumulative
  cache-hit ratio (`🔱NN.N%`) and session cost (`$N.NNN`)
- **bottom** — session name, cwd, git branch + staged/unstaged/ahead/behind,
  entry count (persisted/ephemeral), and extension statuses

No config required. Install and restart pi.

## Install

```bash
pi install /path/to/pi-footer
# Keep ../shared/metrics.ts alongside the extension directories.
```

## Note

The footer and pane both use `../shared/metrics.ts` for usage totals, token
formatting and asynchronous Git status. Neither requires the other. Keep the
sibling `shared/` folder when you copy either extension.

## License

MIT
