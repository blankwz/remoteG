"""Exercise mac-build.sh with fake OS commands; never builds or signs an app.

Run: python scripts/test_mac_build.py [--bash /path/to/bash]
This checks fail-closed control flow, not Apple's signing/TCC implementation.
"""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

parser = argparse.ArgumentParser()
parser.add_argument("--bash", default="bash")
args, unittest_args = parser.parse_known_args()
CERT = b"fixture-only-fixed-signing-certificate"
SHA1 = hashlib.sha1(CERT).hexdigest().upper()
SCRIPT = Path(__file__).with_name("mac-build.sh")


class MacBuildContract(unittest.TestCase):
    def run_fixture(self, scenario="valid", override=""):
        with tempfile.TemporaryDirectory(prefix="rd-mac-build-") as directory:
            root = Path(directory)
            scripts = root / "scripts"
            scripts.mkdir()
            shutil.copyfile(SCRIPT, scripts / SCRIPT.name)
            (root / "apps/rd-controller/src-tauri").mkdir(parents=True)
            bundle = root / "target/release/bundle/macos/rd-controller.app"
            bundle.mkdir(parents=True)
            (bundle / "fixture.txt").write_text("fixture")
            (root / "cert.der").write_bytes(CERT)
            stubs = root / "stubs"
            stubs.mkdir()
            commands = {
                "uname": 'if [ "$SCENARIO" = non_mac ]; then echo Linux; elif [ "${1:-}" = -s ]; then echo Darwin; else echo arm64; fi',
                "security": f'''case "$SCENARIO" in
missing) echo '0 valid identities found';;
duplicate) printf '  1) {SHA1} "rd-controller Local Sign"\\n  2) {SHA1} "rd-controller Local Sign"\\n';;
keychain_error) exit 3;;
*) printf '  1) {SHA1} "rd-controller Local Sign"\\n  1 valid identities found\\n';;
esac''',
                "pnpm": ':',
                "node": 'echo 1.2.3',
                "shasum": 'if command -v sha1sum >/dev/null; then sha1sum "$3"; else /usr/bin/shasum "$@"; fi',
                "ln": 'printf "%s" "$2" > "$3"',
                "codesign": '''if [ "${1:-}" = --verify ] && [ "$SCENARIO" = invalid_seal ]; then exit 4; fi
if [ "${2:-}" = --extract-certificates ]; then
  if [ "$SCENARIO" = wrong_certificate ]; then printf other > "${3}0"; else cp "$FIXTURE_ROOT/cert.der" "${3}0"; fi
fi''',
                "hdiutil": 'for output in "$@"; do :; done; touch "$output"',
            }
            for command, body in commands.items():
                path = stubs / command
                path.write_text('#!/usr/bin/env bash\nprintf "%s %s\\n" "${0##*/}" "$*" >> "$FIXTURE_ROOT/calls.log"\n' + body + "\n", encoding="utf-8", newline="\n")
                path.chmod(0o755)
            env = os.environ.copy()
            env.update(SCENARIO=scenario, RD_MAC_SIGN_IDENTITY=override)
            # bash performs path conversion; avoid mixing Windows and POSIX PATH.
            command = 'export FIXTURE_ROOT="$(cd "$1" && pwd)"; export PATH="$FIXTURE_ROOT/stubs:/usr/bin:/bin"; bash "$FIXTURE_ROOT/scripts/mac-build.sh"'
            result = subprocess.run([args.bash, "-c", command, "fixture", root.as_posix()], env=env, capture_output=True, text=True, encoding="utf-8", timeout=30)
            log_path = root / "calls.log"
            calls = log_path.read_text(encoding="utf-8") if log_path.exists() else ""
            dmgs = list(root.glob("target/release/bundle/dmg/*.dmg"))
            return result, calls, [path.name for path in dmgs]

    def test_preflight_failures_do_not_build_or_package(self):
        for scenario in ["non_mac", "missing", "duplicate", "keychain_error"]:
            with self.subTest(scenario=scenario):
                result, calls, dmgs = self.run_fixture(scenario)
                self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIn("uname -s", calls)
                if scenario != "non_mac":
                    self.assertIn("security find-identity -v -p codesigning", calls)
                self.assertNotIn("pnpm ", calls)
                self.assertNotIn("hdiutil ", calls)
                self.assertEqual(dmgs, [])

    def test_other_identity_cannot_override_project_contract(self):
        result, calls, dmgs = self.run_fixture(override="Other Identity")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("pnpm ", calls)
        self.assertEqual(dmgs, [])

    def test_bad_seal_or_leaf_certificate_prevents_packaging(self):
        for scenario in ["invalid_seal", "wrong_certificate"]:
            with self.subTest(scenario=scenario):
                result, calls, dmgs = self.run_fixture(scenario)
                self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIn("codesign --verify --deep --strict", calls)
                self.assertNotIn("hdiutil ", calls)
                self.assertEqual(dmgs, [])

    def test_fixed_identity_is_verified_before_packaging(self):
        result, calls, dmgs = self.run_fixture(override="rd-controller Local Sign")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(f"codesign --force --deep --sign {SHA1} --identifier com.rd.controller", calls)
        self.assertLess(calls.index("codesign --verify"), calls.index("codesign --display --extract-certificates"))
        self.assertLess(calls.index("codesign --display --extract-certificates"), calls.index("hdiutil "))
        self.assertEqual(dmgs, ["rd-controller_1.2.3_aarch64.dmg"])


if __name__ == "__main__":
    unittest.main(argv=[__file__, *unittest_args])
