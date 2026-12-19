/**
 * Tools Extension
 *
 * Provides a /tools command to enable/disable tools interactively.
 * Tool selection persists across session reloads and respects branch navigation.
 */

import type { ExtensionAPI, ExtensionContext, ToolInfo } from "@earendil-works/pi-coding-agent";
import { getSettingsListTheme } from "@earendil-works/pi-coding-agent";
import { Container, type SettingItem, SettingsList, truncateToWidth } from "@earendil-works/pi-tui";

interface ToolsState {
	enabledTools: string[];
	knownTools?: string[];
}

export default function registerTools(pi: ExtensionAPI) {
	let enabledTools: Set<string> = new Set();
	let allTools: ToolInfo[] = [];

	function persistState() {
		pi.appendEntry<ToolsState>("tools-config", {
			enabledTools: Array.from(enabledTools),
			knownTools: allTools.map(t => t.name),
		});
	}

	function applyTools() {
		pi.setActiveTools(Array.from(enabledTools));
	}

	function restoreFromBranch(ctx: ExtensionContext) {
		allTools = pi.getAllTools();
		const branchEntries = ctx.sessionManager?.getBranch?.() ?? [];
		let saved: ToolsState | undefined;

		for (const entry of branchEntries) {
			if (entry.type === "custom" && entry.customType === "tools-config") {
				const data = entry.data as ToolsState | undefined;
				if (Array.isArray(data?.enabledTools)) saved = data;
			}
		}

		if (saved) {
			const available = new Set(allTools.filter(t => t.exposure !== "hidden").map(t => t.name));
			enabledTools = new Set(saved.enabledTools.filter(t => available.has(t)));
			// A saved selection predates tools registered by a later SDK or extension.
			if (Array.isArray(saved.knownTools)) {
				const known = new Set(saved.knownTools);
				for (const name of pi.getActiveTools()) {
					if (!known.has(name) && available.has(name)) enabledTools.add(name);
				}
			}
			applyTools();
		} else {
			enabledTools = new Set(pi.getActiveTools());
		}
	}

	pi.registerCommand("tools", {
		description: "Select model tools and inspect Codemode exposure",
		handler: async (_args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("/tools requires TUI mode", "error");
				return;
			}

			allTools = pi.getAllTools();
			enabledTools = new Set(pi.getActiveTools());
			const visible = allTools.filter(tool => tool.exposure !== "hidden");
			if (!visible.length) return ctx.ui.notify("No selectable tools", "info");

			await ctx.ui.custom((tui, theme, _kb, done) => {
				const items: SettingItem[] = visible.map(tool => {
					const indirect = tool.exposure === "deferred" || tool.exposure === "codemode";
					const values = ["active", indirect ? "Codemode only" : "inactive"];
					return {
						id: tool.name,
						label: tool.name + " · " + tool.exposure,
						currentValue: values[enabledTools.has(tool.name) ? 0 : 1],
						values,
					};
				});

				const container = new Container();
				container.addChild(
					new (class {
						render(width: number) {
							const title = "Model tools · inactive does not revoke Codemode access";
							return [truncateToWidth(theme.fg("accent", theme.bold(title)), width), ""];
						}
						invalidate() {}
					})(),
				);

				const settingsList = new SettingsList(
					items,
					Math.min(items.length + 2, 15),
					getSettingsListTheme(),
					(id, newValue) => {
						enabledTools = new Set(pi.getActiveTools());
						if (newValue === "active") enabledTools.add(id);
						else enabledTools.delete(id);
						applyTools();
						persistState();
					},
					() => done(undefined),
				);

				container.addChild(settingsList);

				return {
					render(width: number) { return container.render(width); },
					invalidate() { container.invalidate(); },
					handleInput(data: string) {
						settingsList.handleInput?.(data);
						tui.requestRender();
					},
				};
			});
		},
	});

	pi.on("session_start", async (_event, ctx) => { restoreFromBranch(ctx); });
	pi.on("session_tree", async (_event, ctx) => { restoreFromBranch(ctx); });
}
