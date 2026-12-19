"""Command dispatch and local verification. Network checks require explicit opt-in."""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

import audit
import deploy
import gen
import upstream

EXT = gen.ROOT / "harness/pi/extensions"


def pi_sdk():
    """Find the actual npm target, not an arbitrary global Pi version."""
    if os.getenv("PI_SDK"):
        return Path(os.environ["PI_SDK"]).resolve()
    binary = shutil.which("pi")
    if not binary:
        return None
    target = Path(binary).resolve()
    # pnpm's shell shim records the absolute CLI path. Do not execute or source it.
    with target.open("rb") as stream:
        match = re.search(rb"^# cmd-shim-target=(.+)$", stream.read(65536), re.MULTILINE)
    if match:
        target = Path(os.fsdecode(match[1].strip())).resolve()
    return next((p for p in target.parents if p.name == "pi-coding-agent" and (p / "package.json").exists()), None)


def check(quick):
    """Never install dependencies, update remote pins or deploy outside temp fixtures."""
    failures = []
    for name, verify in (("doctor", deploy.cmd_doctor), ("scan", deploy.cmd_scan),
                         ("exports", gen.check_generated), ("audit", audit.run)):
        if verify():
            failures.append(name)
    if failures:
        print("[FAIL]", ", ".join(failures))
        return 1
    print(f"[OK] {len(upstream.sources())} upstream records (offline)", flush=True)
    subprocess.run([sys.executable, "-B", gen.DEPLOY / "test_aikit.py"], cwd=gen.ROOT, check=True)
    if quick:
        print("[OK] core checks only; Pi suite not requested")
        return 0
    env = os.environ.copy()
    env["PI_OFFLINE"] = "1"
    sdk = pi_sdk()
    if sdk:
        env["PI_SDK"] = str(sdk)
    modules = gen.DEPLOY / "node_modules"
    env["NODE_PATH"] = os.pathsep.join(filter(None, [str(modules), env.get("NODE_PATH")]))
    if not (modules / "typescript").is_dir() and not os.getenv("NODE_PATH"):
        raise SystemExit("Missing TypeScript dependencies. Run npm ci --prefix deploy --ignore-scripts")
    checks = EXT / "checks"
    for cmd in (["node", checks / "check.mjs"],
                ["node", "--test", checks / "extensions.test.mjs"],
                [sys.executable, "-B", EXT / "pi-board/scripts/test_board.py"]):
        subprocess.run(cmd, cwd=gen.ROOT, env=env, check=True)
    print("[OK] core, temporary installs and Pi tests")
    return 0


def main(argv):
    if argv and argv[0] in {"deploy", "agents", "tui", "list", "scan", "doctor", "gen"}:
        return deploy.main(argv)
    if argv and argv[0] == "upstream":
        return upstream.run(argv[1:])
    if argv and argv[0] == "outdated":
        return upstream.run(argv)
    parser = argparse.ArgumentParser(prog="aikit", description=__doc__)
    subs = parser.add_subparsers(dest="command")
    for name, summary in {
        "doctor": "validate catalog, presets and package paths",
        "list": "list resources (filter with --cat / --tag)",
        "scan": "compare module directories and manifest",
        "gen": "render TOML exports (--force to refresh)",
        "deploy": "preview by default; choose --project PATH or --global to apply",
        "tui": "interactive resource-only picker",
        "upstream": "list (offline), check or diff NAME (network)",
        "outdated": "list changed upstream revisions (network)",
    }.items():
        subs.add_parser(name, help=summary)
    subs.add_parser("presets", help="list expanded preset sizes")
    subs.add_parser("audit", help="inventory and secret scan").add_argument("--json", action="store_true")
    subs.add_parser("check", help="run verification suite").add_argument(
        "--quick", action="store_true", help="skip Pi SDK and board tests")
    args = parser.parse_args(argv)
    if args.command == "audit":
        return audit.run(args.json)
    if args.command == "check":
        return check(args.quick)
    if args.command == "presets":
        manifest = gen.load_manifest()
        for preset in gen.load_presets():
            count = len(gen.expand_preset(preset, manifest))
            print(f"{preset['_id']:30} {count:3}  {preset.get('description', '')}")
        return 0
    parser.print_help()
    return 0
