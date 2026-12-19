import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { homedir } from "node:os";
import { formatTokens, gitStatus, parseStatus, sessionUsage } from "../shared/metrics.ts";

function shortPath(p: string): string {
  const h = homedir();
  if (p === h) return "~";
  if (h && p.indexOf(h+"/") === 0) return "~"+p.slice(h.length);
  return p;
}

function formatCost(c: number): string {
  if (c <= 0) return "$0";
  return "$" + c.toFixed(3);
}

export default function registerFooter(pi: ExtensionAPI): void {
  let refresh: (() => void) | undefined;
  pi.events.on("aikit:footer:probe", () => {
    if (refresh) pi.events.emit("aikit:footer:active", true);
  });
  pi.on("agent_settled", () => refresh?.());
  pi.on("session_start", (_event, ctx: ExtensionContext) => {
    if (ctx.mode !== "tui") return;
    ctx.ui.setFooter((tui, theme, footerData) => {
      let git = parseStatus("");
      let revision = 0;
      let lastLeaf: string | null | undefined;
      let usageStats = sessionUsage([]);
      let entries = 0;
      function updateGit() {
        const id = ++revision;
        void gitStatus(ctx.cwd).then((result) => {
          if (id !== revision) return;
          git = result;
          tui.requestRender();
        });
      }
      refresh = updateGit;
      updateGit();
      const unsubscribe = footerData.onBranchChange(updateGit);
      return {
        render: function (width: number): string[] {
          try {
            if (width <= 0) return [""];

            const pv = ctx.model?.provider || "";
            const mid = ctx.model?.id || "";
            const th = pi.getThinkingLevel();
            const cu = ctx.getContextUsage();
            const pctVal = cu?.percent ?? 0;
            const win = (cu?.contextWindow || 0) > 0 ? formatTokens(cu?.contextWindow ?? 0) : "?";

            // Cache-hit ratio + cost, cumulative over the session (same source as
            // the default Pi footer). Shown next to the context usage on this line.
            const leaf = ctx.sessionManager.getLeafId();
            if (leaf !== lastLeaf) {
              lastLeaf = leaf;
              usageStats = sessionUsage(ctx.sessionManager.getEntries());
              entries = ctx.sessionManager.getBranch().length;
            }
            const { branch: gitBranch, staged: gitStaged, unstaged: gitUnstaged, ahead: gitAhead, behind: gitBehind } = git;
            const usageSuffixParts: string[] = [];
            if (usageStats.hasCache && usageStats.hitPct !== undefined) {
              usageSuffixParts.push(theme.fg("syntaxType", "\uf1c0"+usageStats.hitPct.toFixed(1)+"%"));
            }
            if (usageStats.cost > 0) {
              usageSuffixParts.push(theme.fg("syntaxString", formatCost(usageStats.cost)));
            }
            const usageSuffix = usageSuffixParts.length ? " "+usageSuffixParts.join(" ") : "";

            const sessionIcon = "\uf2bd";
            const gitIcon = "\uf126";
            const entriesIcon = "\uf0ae";
            const providerIcon = "\uf0ac";
            const modelIcon = "\uf013";
            let left = theme.fg("accent",providerIcon+" "+pv)+" · "+theme.fg("syntaxType",modelIcon+" "+mid);
            if (th && th!=="off") left += " · "+theme.fg("thinkingMedium","\uee9c")+" "+th;

            const right = (cu?.percent == null ? "?" : Math.round(pctVal)+"%")+"/"+win;
            const barW = Math.max(2, width - visibleWidth(left) - visibleWidth(right + usageSuffix) - 5);
            const filled = Math.max(0, Math.min(barW, Math.round(pctVal/100*barW)));
            const barColor = pctVal >= 90 ? "error" : pctVal >= 70 ? "warning" : "syntaxString";
            let top = left+" · ";
            top += theme.fg(barColor, "\u2501".repeat(filled))+theme.fg("dim", "\u2501".repeat(Math.max(0,barW-filled)));
            top += " "+theme.fg(barColor, right)+usageSuffix;

            const sessionName = ctx.sessionManager?.getSessionName?.() || "";
            const sp = shortPath(ctx.cwd);
            const lastSlash = sp.lastIndexOf("/");
            const dirBase = lastSlash >= 0 ? sp.slice(lastSlash + 1) : sp;
            const dirPrefix = lastSlash >= 0 ? sp.slice(0, lastSlash + 1) : "";
            const cwdPart = dirPrefix ? theme.fg("muted",dirPrefix)+theme.fg("syntaxFunction",dirBase) : theme.fg("syntaxFunction",dirBase);

            let bottom = "";

            // session name
            if (sessionName) bottom += theme.fg("accent",sessionIcon+" "+sessionName) + " · ";

            // cwd
            const dirIcon = "\uf4d3";
            bottom += theme.fg("syntaxFunction",dirIcon)+" "+cwdPart + " · ";

            // git
            if (gitBranch) {
              const gitParts = [theme.fg("accent",gitIcon)+" "+theme.fg("syntaxType",gitBranch)];
              if (gitStaged > 0) gitParts.push(theme.fg("syntaxString","\u25CF"+gitStaged));
              if (gitUnstaged > 0) gitParts.push(theme.fg("warning","\u007E"+gitUnstaged));
              if (gitAhead > 0) gitParts.push(theme.fg("syntaxType","\u2191"+gitAhead));
              if (gitBehind > 0) gitParts.push(theme.fg("warning","\u2193"+gitBehind));
              bottom += gitParts.join(" ") + " · ";
            }

            // entries
            if (entries > 0) {
              const sessionFile = ctx.sessionManager?.getSessionFile?.();
              const persisted = !!sessionFile;
              bottom += theme.fg("syntaxType",entriesIcon+" "+entries)+" "+theme.fg(persisted?"syntaxString":"muted",persisted?"persisted":"ephemeral");
            }

            // ext icons
            const extStatuses = footerData.getExtensionStatuses();
            if (extStatuses && extStatuses.size > 0) {
              const extParts: string[] = [];
              extStatuses.forEach(function(v: string) {
                const s = v.replace(/[\r\n\t]/g," ").replace(/ +/g," ").trim();
                if (s) extParts.push(s);
              });
              if (extParts.length>0) bottom += " · "+extParts.join(" ");
            }
            // Top line always fits (bar flexes to width). Bottom line wraps so
            // extension statuses are not cut off / hidden behind the pane.
            const lines = [truncateToWidth(" "+top, width, "")];
            const wrappedBottom = wrapTextWithAnsi(" "+bottom, Math.max(1, width)).slice(0, 3);
            for (let wi=0; wi<wrappedBottom.length; wi++) lines.push(wrappedBottom[wi]);
            return lines;
          } catch (_e) {
            console.error("[pi-footer]", _e);
            return [""];
          }
        },
        invalidate: function () {},
        dispose() {
          revision++;
          unsubscribe();
          if (refresh === updateGit) refresh = undefined;
        },
      };
    });
  });

  pi.on("session_shutdown", function () {
    refresh = undefined;
  });
}
