"""Offline resource inventory. Report locations, never snippets of potential secrets."""
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import unquote

from gen import ROOT, load_manifest

# Conservative signatures only. This is not a history scan or proof of absence.
SECRET = re.compile(
    r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"
    r"|\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[\w]{50,}|AKIA[A-Z0-9]{16}|sk-(?:proj-)?[\w-]{32,})\b"
    r"""|(?i:\b(?:api[_-]?key|access[_-]?token|password|client[_-]?secret)\b["']?\s*[:=]\s*["'][A-Za-z0-9_+./=-]{20,}["'])"""
)
LINK = re.compile(r"\]\((?:<([^>]+)>|([^\s()]+))(?:\s+[\"'][^)]*)?\)")
FENCE = re.compile(r"^(?:```|~~~)", re.M)


def files():
    # Include new resources before the first commit. Never traverse submodules.
    raw = subprocess.check_output(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=ROOT)
    for name in sorted(set(raw.decode("utf-8", "surrogateescape").split("\0"))):
        path = ROOT / name
        if name and not path.is_symlink() and path.is_file() and path.resolve().is_relative_to(ROOT):
            yield Path(name)


def kind(path):
    if path.name == "SKILL.md":
        return "skills"
    if path.suffix != ".md" or path.name in {"README.md", "AGENTS.md", "CONTEXT.md"}:
        return None
    if set(path.parts) & {"command", "commands"}:
        return "commands"
    if set(path.parts) & {"agent", "agents", "persona", "rpiv-agents", "pi-astro-agents"}:
        return "agents"
    return None


def frontmatter(text):
    import yaml
    lines = text.lstrip("\ufeff").splitlines()
    if not lines or lines[0].strip() != "---":
        return {}, "no frontmatter"
    try:
        end = lines.index("---", 1)
        data = yaml.safe_load("\n".join(lines[1:end]))
        if isinstance(data, dict):
            return data, None
    except (ValueError, yaml.YAMLError, RecursionError):
        pass
    return {}, "invalid YAML frontmatter"


def missing_links(path, text):
    in_code = False
    for number, line in enumerate(text.splitlines(), 1):
        if FENCE.match(line.lstrip()):
            in_code = not in_code
        if in_code:
            continue
        for match in LINK.finditer(re.sub(r"`[^`]*`", "", line)):
            link = unquote((match[1] or match[2]).split("#")[0].split("?")[0])
            if link in ("", "url", "path", "relative-path") or re.match(r"^(?:[a-zA-Z]+:|/|~|\$)", link) or any(c in link for c in "{}*<>"):
                continue
            dest = (ROOT / path.parent / link).resolve()
            if not dest.is_relative_to(ROOT) or not dest.exists():
                yield number


def inventory():
    catalog = {e["path"] for section in load_manifest().values() for e in section}
    names, contents, policies = defaultdict(list), defaultdict(list), defaultdict(set)
    records, findings = [], []
    scanned = 0

    def report(category, path, severity="review"):
        findings.append({"severity": severity, "issue": category, "path": str(path)})

    for path in files():
        raw = (ROOT / path).read_bytes()
        if b"\0" in raw[:4096]:
            continue
        scanned += 1
        text = raw.decode("utf-8", "replace")
        for hit in SECRET.finditer(text):
            report("possible secret", f"{path}:{text.count(chr(10), 0, hit.start()) + 1}", "error")
        section = kind(path)
        if not section:
            continue
        data, problem = frontmatter(text)
        name = data.get("name")
        label = name if isinstance(name, str) and name else (path.parent.name if section == "skills" else path.stem)
        desc = data.get("description")
        length = len(desc.strip()) if isinstance(desc, str) else 0
        archived = path.parts[0] == "opt"
        strict = section == "skills" and path.parts[0] == "modules"
        if problem:
            report(problem, path, "error" if strict else "review")
        elif section == "skills" and (not isinstance(name, str) or not name.strip() or not length):
            report("missing skill name or description", path, "error" if strict else "review")
        if length > 512:
            report("description >512 characters", path)
        if section == "skills" and not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", label):
            report("nonportable skill name", path)
        if section == "skills" and label != path.parent.name:
            report("skill name differs from directory", path)
        if path.parts[0] == "modules" and not any(str(p) in catalog for p in [path, *path.parents]):
            report("unregistered module resource", path, "error")
        for line in missing_links(path, text):
            report("check Markdown link", f"{path}:{line}")
        if re.search(r"(?:codekit|speckit|harness/agents/pi)/|deploy/deploy\.py gen-lua", text):
            report("check old layout or install instructions", path)
        key = (section, label.casefold())
        names[key].append(str(path))
        contents[sha256(raw).digest()].append(str(path))
        if section == "agents" and not archived:
            policies[key].add(str({k: data[k] for k in ("tools", "model", "permission", "mode") if k in data}))
        records.append({"kind": section, "path": str(path), "description_chars": length})
    for key, paths in names.items():
        if len(paths) > 1:
            report("duplicate " + key[0].removesuffix("s") + " name", " | ".join(paths))
        if len(policies[key]) > 1:
            report("same agent name, different tool/model policy", " | ".join(paths))
    for paths in contents.values():
        if len(paths) > 1:
            report("identical content", " | ".join(paths))
    return {"text_files": scanned, "counts": dict(Counter(r["kind"] for r in records)),
            "resources": records, "findings": findings}


def run(as_json=False):
    try:
        result = inventory()
    except ImportError as exc:
        raise SystemExit("audit needs PyYAML (Arch: python-yaml)") from exc
    if as_json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print("Inventory:", result["counts"], "· text files scanned:", result["text_files"])
        for issue, count in sorted(Counter(f["issue"] for f in result["findings"]).items()):
            print(f"{count:4}  {issue}")
        for f in result["findings"]:
            if f["severity"] == "error":
                print("[FAIL]", f["issue"], f["path"])
        print("Use audit --json for all locations. Review items are not automatic deletions.")
    return int(any(f["severity"] == "error" for f in result["findings"]))


if __name__ == "__main__":
    raise SystemExit(run())
