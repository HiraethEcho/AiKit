"""Compare verified GitHub pins with remote HEAD without fetching into the checkout."""
import argparse
import configparser
from concurrent.futures import ThreadPoolExecutor
import os
import re
import subprocess
import tomllib
from urllib.request import Request, urlopen

from gen import ROOT

REV = re.compile(r"[0-9a-f]{40}")
REPO = re.compile(r"[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+")
MODES = {"mirror", "adapted", "reference"}


def sources():
    with (ROOT / "upstream.toml").open("rb") as stream:
        records = tomllib.load(stream)
    modules = configparser.ConfigParser(interpolation=None)
    modules.read(ROOT / ".gitmodules")
    for section in modules.sections():
        path = modules[section]["path"]
        name = path.rsplit("/", 1)[-1]
        if name in records:
            raise ValueError(f"duplicate upstream: {name}")
        url = modules[section]["url"]
        repo = url.removeprefix("git@github.com:").removeprefix("https://github.com/").removesuffix(".git")
        row = subprocess.check_output(["git", "ls-files", "--stage", "--", path], cwd=ROOT, text=True)
        if not row.startswith("160000 ") or len(row.splitlines()) != 1:
            raise ValueError(f"missing Git submodule pin: {path}")
        records[name] = dict(repo=repo, revision=row.split()[1], mode="reference", path=path)
    for name, rec in records.items():
        repo = rec["repo"]
        if not REPO.fullmatch(repo) or set(repo.split("/")) & {".", ".."}:
            raise ValueError(f"unsupported GitHub repository for {name}")
        if rec["mode"] not in MODES or not REV.fullmatch(rec["revision"]):
            raise ValueError(f"invalid upstream pin for {name}")
        for path in [rec["path"], *rec.get("related", [])]:
            local = ROOT / path
            if not local.resolve().is_relative_to(ROOT) or (rec["mode"] != "reference" and not local.exists()):
                raise ValueError(f"invalid upstream path: {path}")
    return records


def remote_head(repo):
    # Public read only. No checkout, local Git config, credential helpers or interactive login.
    result = subprocess.run(["git", "-c", "credential.helper=", "ls-remote", "--exit-code",
                             f"https://github.com/{repo}.git", "HEAD"],
                            cwd="/", env={**os.environ, "GIT_CONFIG_GLOBAL": os.devnull,
                                          "GIT_CONFIG_NOSYSTEM": "1", "GIT_TERMINAL_PROMPT": "0"},
                            timeout=20, text=True, capture_output=True)
    rev = result.stdout.partition("\t")[0]
    if result.returncode or not REV.fullmatch(rev):
        raise OSError("HEAD unavailable")
    return rev


def compare_url(record, head):
    return f"https://github.com/{record['repo']}/compare/{record['revision']}...{head}"


def upstream_diff(record, head):
    if head == record["revision"]:
        return "No upstream changes."
    url = compare_url(record, head)
    req = Request(url + ".diff", headers={"User-Agent": "AiKit-read-only"})
    with urlopen(req, timeout=20) as response:
        data = response.read(2_000_001)
    if len(data) > 2_000_000 or not data.startswith(b"diff --git "):
        raise ValueError("diff unavailable or too large: " + url)
    text = data.decode("utf-8", "replace")
    return re.sub(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]", "", text)


def run(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("list", "check", "diff", "outdated"))
    parser.add_argument("name", nargs="?")
    args = parser.parse_args(argv)
    records = sources()
    if args.action == "diff" and not args.name:
        parser.error("diff requires a source name")
    if args.name:
        if args.name not in records:
            parser.error("unknown upstream: " + args.name)
        records = {args.name: records[args.name]}
    if args.action == "list":
        for name, rec in records.items():
            print(name, rec["mode"], rec["revision"], rec["repo"], rec["path"])
        return 0

    errors = 0
    with ThreadPoolExecutor(max_workers=4) as pool:
        checks = {name: pool.submit(remote_head, rec["repo"]) for name, rec in records.items()}
        for name, task in checks.items():
            rec = records[name]
            try:
                head = task.result()
                if args.action == "diff":
                    print(upstream_diff(rec, head))
                    continue
                if head != rec["revision"]:
                    print(f"[changed] {name} ({rec['mode']}) {compare_url(rec, head)}")
                elif args.action != "outdated":
                    print(f"[current] {name} {head[:12]}")
            except (OSError, subprocess.TimeoutExpired, ValueError) as exc:
                errors += 1
                print(f"[unavailable] {name}: {exc}")
    return int(bool(errors))


if __name__ == "__main__":
    import sys
    raise SystemExit(run(sys.argv[1:]))
