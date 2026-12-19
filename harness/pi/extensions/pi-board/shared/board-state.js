// pi-board: shared/board-state.js
// Atomic persistence for BoardState: write tmp + rename, keep a .bak of the
// previous file, recover from .bak when the main file is corrupt.

import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { createEmptyState, normalizeState } from "./board-model.js";

/** Resolve the board state file path. Prefers <cwd>/.pi/board.json; falls back to ~/.pi/board/board.json. */
export function resolveStatePath(cwd) {
  try {
    const dir = resolve(String(cwd ?? process.cwd()), ".pi");
    return join(dir, "board.json");
  } catch {
    return join(homedir(), ".pi", "board", "board.json");
  }
}

/**
 * Load state from disk (with .bak fallback).
 * @returns {{ state: import("./board-model.js").BoardState, filePath: string, restored: boolean, fromBackup: boolean }}
 */
export function loadState(filePath) {
  const path = filePath || resolveStatePath(process.cwd());
  const readJson = (p) => {
    try {
      if (!lstatSync(dirname(p)).isDirectory() || !lstatSync(p).isFile()) return { state: null, ok: false };
      const raw = JSON.parse(readFileSync(p, "utf8"));
      const state = normalizeState(raw);
      return state ? { state, ok: true } : { state: null, ok: false };
    } catch {
      return { state: null, ok: false };
    }
  };

  const main = readJson(path);
  if (main.ok) return { state: main.state, filePath: path, restored: true, fromBackup: false };

  const bak = path + ".bak";
  const backup = readJson(bak);
  if (backup.ok) return { state: backup.state, filePath: path, restored: true, fromBackup: true };

  return { state: createEmptyState(), filePath: path, restored: false, fromBackup: false };
}

function replaceFile(path, text) {
  const tmp = path + "." + randomUUID() + ".tmp";
  writeFileSync(tmp, text, { mode: 0o600, flag: "wx" });
  try {
    renameSync(tmp, path);
  } catch (error) {
    unlinkSync(tmp);
    throw error;
  }
}

/** Leave the current file intact on failure. Never follow linked storage. */
export function saveState(state, filePath) {
  const path = filePath || resolveStatePath(process.cwd());
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    if (!lstatSync(dirname(path)).isDirectory()) return false;
    const current = lstatSync(path, { throwIfNoEntry: false });
    if (current && !current.isFile()) return false;
    if (current) {
      try {
        const previous = readFileSync(path, "utf8");
        if (normalizeState(JSON.parse(previous))) replaceFile(path + ".bak", previous);
      } catch {
        // Keep the last valid backup when the main file is corrupt.
      }
    }
    replaceFile(path, JSON.stringify(state, null, 2));
    return true;
  } catch {
    return false;
  }
}
