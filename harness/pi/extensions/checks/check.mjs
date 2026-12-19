import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { root, sdk } from "./sdk.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const fromPi = createRequire(join(sdk, "package.json"));
const deps = name => dirname(fromPi.resolve(name));
const files = ts.sys.readDirectory(root, [".ts"], ["**/node_modules/**", "**/client/**"], ["pi-*/**/*.ts", "shared/*.ts"]);
if (!files.length) throw new Error("No extension sources found");
const program = ts.createProgram(files, {
  strict: true, skipLibCheck: true, allowJs: true, noEmit: true, allowImportingTsExtensions: true,
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023, moduleResolution: ts.ModuleResolutionKind.Bundler,
  types: ["node"], typeRoots: [dirname(dirname(require.resolve("@types/node/package.json")))],
  paths: {
    "@earendil-works/pi-coding-agent": [join(sdk, "dist/index.d.ts")],
    "@earendil-works/pi-tui": [join(deps("@earendil-works/pi-tui"), "index.d.ts")],
    typebox: [join(deps("typebox"), "index.d.mts")],
  },
});
const diagnostics = ts.getPreEmitDiagnostics(program);
console.log(`Pi ${JSON.parse(readFileSync(join(sdk, "package.json"))).version} · ${files.length} TypeScript files · ${diagnostics.length} diagnostics`);
if (diagnostics.length) {
  console.error(ts.formatDiagnostics(diagnostics, ts.createCompilerHost(program.getCompilerOptions())));
  process.exitCode = 1;
}
