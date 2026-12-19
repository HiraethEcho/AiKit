"""Offline regression checks. No calls to live deployment or upstream hosts."""
import contextlib
import io
import json
from pathlib import Path
import subprocess
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

import upstream

import audit
import deploy
import gen


class Catalog(unittest.TestCase):
    def test_doctor(self):
        with contextlib.redirect_stdout(io.StringIO()) as log:
            status = deploy.cmd_doctor()
        self.assertEqual(status, 0, log.getvalue())

    def test_rendered_sources(self):
        settings = gen.render_pi_settings()
        self.assertEqual(settings["skills"], [])
        self.assertEqual({Path(p).stem for p in settings["prompts"]}, {"handoff", "pickup"})
        self.assertEqual(gen.load_agents()["agents"]["presets"], ["minimal"])
        for key in ("skills", "prompts"):
            for src in settings[key]:
                self.assertTrue(Path(src).is_absolute() and Path(src).exists(), src)
        self.assertNotIn("mcp", settings)
        self.assertIn("git:github.com/Andy8647/pi-tidy", settings["packages"])
        self.assertEqual({Path(p).name for p in settings["packages"] if Path(p).is_absolute()},
                         {"pi-toolkit", "pi-asks", "pi-board", "pi-footer"})

    def test_profiles(self):
        manifest, presets = gen.load_manifest(), gen.load_presets()
        for name in ("minimal", "coding", "spec", "paper", "research", "full"):
            selected = gen.expand_presets_by_id([name], manifest, presets)
            self.assertTrue(selected)
            settings = gen.render_pi_settings([name])
            for section, setting in (("skills", "skills"), ("commands", "prompts")):
                paths = [e["path"] for e in selected if e["_sec"] == section]
                self.assertEqual(len(paths), len(settings[setting]))
                for path in settings[setting]:
                    self.assertTrue(Path(path).exists(), path)
            self.assertNotIn("dev:ponytail-task-to-pr", [e["_qual_id"] for e in selected])
        self.assertIn("base:brainstorm", [e["_qual_id"] for e in gen.expand_presets_by_id(["full"], manifest, presets)])

    def test_metadata_and_secret_detector(self):
        self.assertEqual(audit.frontmatter("---\nname: example\n---\n")[0]["name"], "example")
        self.assertIsNotNone(audit.frontmatter("---\nname: [\n---")[1])
        self.assertTrue(audit.SECRET.search("ghp_" + "A" * 38))
        self.assertFalse(audit.SECRET.search('api_key = "example"'))
        self.assertEqual(list(audit.missing_links(Path("docs/test.md"), "[a](missing-example.md)")), [1])

    def test_resource_scan(self):
        with contextlib.redirect_stdout(io.StringIO()) as log:
            status = deploy.cmd_scan()
        self.assertEqual(status, 0, log.getvalue())


class Upstreams(unittest.TestCase):
    def test_compare_without_network(self):
        sources = upstream.sources()
        pony = sources["ponytail"]
        self.assertEqual(pony["mode"], "adapted")
        self.assertTrue(any(s["mode"] == "reference" for s in sources.values()))
        self.assertIn(pony["revision"], (gen.ROOT / pony["path"] / "SKILL.md").read_text())
        with patch.object(upstream, "remote_head", return_value=pony["revision"]), \
                contextlib.redirect_stdout(io.StringIO()) as stdout:
            self.assertEqual(upstream.run(["outdated", "ponytail"]), 0)
            self.assertEqual(stdout.getvalue(), "")
            self.assertEqual(upstream.run(["diff", "ponytail"]), 0)
            self.assertIn("No upstream changes", stdout.getvalue())
        with patch.object(upstream, "remote_head", return_value="f" * 40), \
                contextlib.redirect_stdout(io.StringIO()) as stdout:
            self.assertEqual(upstream.run(["check", "ponytail"]), 0)
            self.assertIn("[changed] ponytail", stdout.getvalue())
        with patch.object(upstream, "remote_head", side_effect=OSError("offline")), \
                contextlib.redirect_stdout(io.StringIO()) as stdout:
            self.assertNotEqual(upstream.run(["outdated", "ponytail"]), 0)
            self.assertIn("[unavailable]", stdout.getvalue())

    def test_diff(self):
        pony = upstream.sources()["ponytail"]
        with patch.object(upstream, "urlopen", return_value=io.BytesIO(b"diff --git a/a b/a\n+changed")):
            self.assertIn("+changed", upstream.upstream_diff(pony, "a" * 40))


class Deployment(unittest.TestCase):
    def run_core(self, *args):
        return subprocess.run([sys.executable, "-B", gen.DEPLOY / "deploy.py", *args],
                              capture_output=True, text=True, timeout=20)

    def test_launchers(self):
        for command, ext in (("bash", "sh"), ("lua", "lua"), ("node", "ts"), ("bun", "ts")):
            if not shutil.which(command):
                continue
            with self.subTest(runtime=command), tempfile.TemporaryDirectory(prefix="project's dir ") as tmp:
                for args in (["list", "--cat", "dev"], ["doctor"], ["scan"],
                             ["agents", "--dry-run", "--project", tmp], ["agents", "--preset", "absent"]):
                    reference = self.run_core(*args)
                    result = subprocess.run([command, gen.DEPLOY / f"deploy.{ext}", *args],
                                            text=True, capture_output=True, timeout=20)
                    self.assertEqual((result.stdout, result.stderr, result.returncode),
                                     (reference.stdout, reference.stderr, reference.returncode))
                self.assertFalse(list(Path(tmp).iterdir()))

    def test_existing_config_and_conflict(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            settings = root / ".pi/settings.json"
            settings.parent.mkdir()
            original = '{"userSetting": 123}'
            settings.write_text(original)
            args = ("agents", "--project", tmp, "--preset", "code:base")
            dry = self.run_core(*args, "--dry-run")
            self.assertEqual(dry.returncode, 0, dry.stderr)
            self.assertFalse((root / ".agents").exists())
            self.assertEqual(settings.read_text(), original)
            result = self.run_core(*args)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(settings.read_text())["userSetting"], 123)
            self.assertEqual(next(settings.parent.glob("settings.json.bak-*")).read_text(), original)
            for suffix in ("skills/pickup", "commands/pickup.md"):
                self.assertTrue((root / ".agents" / suffix).is_symlink())
            self.assertEqual(self.run_core(*args).returncode, 0)
            self.assertEqual(len(list(settings.parent.glob("settings.json.bak-*"))), 1)

    def test_all_public_presets_in_fresh_projects(self):
        for name in ("minimal", "coding", "spec", "research", "paper", "full"):
            with self.subTest(preset=name), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                args = [gen.ROOT / "aikit", "deploy", "--project", tmp, "--preset", name]
                subprocess.run([*args, "--dry-run"], check=True, capture_output=True)
                self.assertEqual(list(root.iterdir()), [])
                subprocess.run(args, check=True, capture_output=True)
                cfg = json.loads((root / ".pi/settings.json").read_text())
                self.assertEqual(cfg, gen.render_pi_settings([name]))
                expected = gen.expand_presets_by_id([name], gen.load_manifest(), gen.load_presets())
                for entry in expected:
                    dst = deploy.target_for(entry, root)
                    self.assertTrue(dst.is_symlink() and dst.samefile(gen.ROOT / entry["path"]), dst)
                subprocess.run(args, check=True, capture_output=True)
                self.assertFalse(list(root.rglob("*.bak-*")))

    def test_generated_exports(self):
        import yaml
        for path, data in gen.outputs():
            self.assertEqual(path.read_bytes(), data.encode(), path)
            if path.suffix == ".yaml":
                self.assertEqual(yaml.safe_load(data), json.loads(path.with_suffix(".json").read_text()))
            if path.suffix == ".lua" and shutil.which("lua"):
                subprocess.run(["lua", "-e", "assert(type(dofile(io.read())) == 'table')"],
                               input=str(path) + "\n", text=True, check=True)

    def test_bad_config_fails_before_linking(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / ".pi").mkdir()
            (root / ".pi/settings.json").write_text("{")
            self.assertNotEqual(self.run_core("agents", "--project", tmp).returncode, 0)
            self.assertFalse((root / ".agents").exists())

    def test_duplicate_targets(self):
        with tempfile.TemporaryDirectory() as tmp:
            entries = [e for e in gen.load_manifest()["commands"] if e["id"] == "pickup"]
            self.assertGreaterEqual(len(entries), 2)
            with self.assertRaisesRegex(ValueError, "conflicting"):
                deploy.validate_selection(entries, Path(tmp))


if __name__ == "__main__":
    unittest.main()
