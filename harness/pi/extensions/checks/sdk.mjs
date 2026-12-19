import { createRequire } from "node:module";
import { realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const sdk = realpathSync(process.env.PI_SDK ||
  resolve(dirname(createRequire(import.meta.url).resolve("@earendil-works/pi-coding-agent")), ".."));
