"""Security regressions using synthetic artifacts and an isolated Docker context."""
from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("livestar_signing", ROOT / "scripts/sign-android-release.py")
SIGNING = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SIGNING)
COMMIT = "1" * 40


class SigningSecurityTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="livestar-signing-regression-")
        self.directory = Path(self.temporary.name)
        self.addCleanup(self.temporary.cleanup)

    def artifact(self, *, artifact="release.aab", names=None, **overrides):
        source = self.directory / artifact
        with zipfile.ZipFile(source, "w") as archive:
            for name in names or ["base/manifest/AndroidManifest.xml"]:
                archive.writestr(name, "synthetic test data, not a private credential")
        receipt = {"artifact": artifact, "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                   "debuggable": False, "signed": False, "versionName": "0.5.1", "versionCode": 6, **overrides}
        (self.directory / "verification.json").write_text(json.dumps(receipt))
        (self.directory / "source-commit.txt").write_text(COMMIT)
        return source

    def signer(self, payload=b"synthetic JAR; never executed"):
        tools = self.directory / "tools"
        tools.mkdir(exist_ok=True)
        (tools / "apksigner.jar").write_bytes(payload)
        digest = hashlib.sha256(payload).hexdigest()
        (tools / "provenance.json").write_text(json.dumps({"sha256": digest}))
        return digest

    def test_valid_unsigned_artifact_is_accepted(self):
        source = self.artifact()
        self.assertEqual(SIGNING.verified_input(self.directory, ".aab", COMMIT), source)

    def test_mismatched_commit_is_rejected(self):
        self.artifact()
        with self.assertRaisesRegex(SIGNING.VerificationError, "commit"):
            SIGNING.verified_input(self.directory, ".aab", "2" * 40)

    def test_release_version_is_derived_from_both_receipts_and_normalizes_codes(self):
        self.assertEqual(SIGNING.matching_release_version(
            {"versionName": "0.5.1", "versionCode": "6"},
            {"versionName": "0.5.1", "versionCode": 6}),
            {"versionName": "0.5.1", "versionCode": 6})

    def test_missing_or_malformed_release_metadata_is_rejected(self):
        for override in [{"versionName": None}, {"versionName": ""}, {"versionName": " 0.5.1"},
                         {"versionName": "0.5.1\n"}, {"versionCode": None}, {"versionCode": True},
                         {"versionCode": 0}, {"versionCode": -1}, {"versionCode": "6.0"},
                         {"versionCode": 6.0}, {"versionCode": 2_100_000_001}]:
            with self.subTest(override=override):
                self.artifact(**override)
                with self.assertRaisesRegex(SIGNING.VerificationError, "version"):
                    SIGNING.verified_input(self.directory, ".aab", COMMIT)

    def test_mismatched_apk_and_aab_versions_are_rejected(self):
        for receipt in [{"versionName": "0.5.0", "versionCode": 6},
                        {"versionName": "0.5.1", "versionCode": 5}]:
            with self.subTest(receipt=receipt):
                with self.assertRaisesRegex(SIGNING.VerificationError, "versions must match"):
                    SIGNING.matching_release_version({"versionName": "0.5.1", "versionCode": 6}, receipt)

    def test_debug_and_pre_signed_artifacts_are_rejected(self):
        for override in [{"debuggable": True}, {"debuggable": 0}, {"signed": True}]:
            self.artifact(**override)
            with self.assertRaisesRegex(SIGNING.VerificationError, "unsigned release"):
                SIGNING.verified_input(self.directory, ".aab", COMMIT)

    def test_embedded_private_key_extensions_are_case_insensitive(self):
        self.artifact(names=["base/manifest/AndroidManifest.xml", "nested/OWNER.KEY"])
        with self.assertRaisesRegex(SIGNING.VerificationError, "Credential material"):
            SIGNING.verified_input(self.directory, ".aab", COMMIT)

    def test_receipt_traversal_and_external_symlink_are_rejected(self):
        outside = self.directory / "outside"
        outside.mkdir()
        external = outside / "payload.aab"
        with zipfile.ZipFile(external, "w") as archive:
            archive.writestr("synthetic", "test fixture")
        nested = self.directory / "inputs"
        nested.mkdir()
        (nested / "source-commit.txt").write_text(COMMIT)
        for artifact in ["../outside/payload.aab", "linked.aab"]:
            if artifact == "linked.aab":
                (nested / artifact).symlink_to(external)
            receipt = {"artifact": artifact, "sha256": hashlib.sha256(external.read_bytes()).hexdigest(),
                       "debuggable": False, "signed": False}
            (nested / "verification.json").write_text(json.dumps(receipt))
            with self.assertRaisesRegex(SIGNING.VerificationError, "direct file"):
                SIGNING.verified_input(nested, ".aab", COMMIT)

    def test_valid_independent_signer_pin_is_accepted(self):
        trusted = self.signer()
        self.assertEqual(SIGNING.verified_signer(self.directory, trusted), self.directory / "tools/apksigner.jar")

    def test_replacing_jar_and_adjacent_provenance_cannot_replace_trust_root(self):
        trusted = self.signer()
        self.signer(b"substituted test tool, with matching substituted adjacent metadata")
        with self.assertRaisesRegex(SIGNING.VerificationError, "independently trusted"):
            SIGNING.verified_signer(self.directory, trusted)

    def test_missing_or_malformed_independent_pin_is_rejected(self):
        self.signer()
        for pin in ["", "not-a-digest", "A" * 64]:
            with self.assertRaises(SIGNING.VerificationError):
                SIGNING.verified_signer(self.directory, pin)

    def test_optimized_python_still_rejects_tampered_artifacts(self):
        self.artifact(sha256="0" * 64)
        code = """
import importlib.util, pathlib, sys
spec=importlib.util.spec_from_file_location('signing',sys.argv[1])
module=importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
try: module.verified_input(pathlib.Path(sys.argv[2]),'.aab',sys.argv[3])
except module.VerificationError: sys.exit(0)
sys.exit(8)
"""
        result = subprocess.run([os.sys.executable, "-O", "-c", code,
                                 str(ROOT / "scripts/sign-android-release.py"), str(self.directory), COMMIT],
                                capture_output=True, text=True, timeout=20)
        self.assertEqual(result.returncode, 0, "Optimized Python must preserve trust checks.")

    def test_signing_tool_failure_does_not_log_raw_output(self):
        with patch.object(SIGNING.subprocess, "run", return_value=subprocess.CompletedProcess(
                ["java"], 1, stdout="", stderr="synthetic-sensitive-marker")):
            with self.assertRaisesRegex(RuntimeError, r"java failed \(exit 1\)") as result:
                SIGNING.run(["java", "unused-fixture"])
        self.assertNotIn("synthetic-sensitive-marker", str(result.exception))


class InfrastructureSecurityTests(unittest.TestCase):
    def test_application_role_password_is_not_exposed_in_psql_process_arguments(self):
        with tempfile.TemporaryDirectory(prefix="livestar-role-regression-") as temporary:
            directory = Path(temporary)
            capture = directory / "captured.json"
            psql = directory / "psql"
            psql.write_text("#!/usr/bin/env python3\nimport os,json,sys\nfrom pathlib import Path\n"
                            "Path(os.environ['FIXTURE_CAPTURE']).write_text(json.dumps({"
                            "'args':sys.argv[1:],'stdin':sys.stdin.read(),"
                            "'passwordAvailableToGetenv':bool(os.environ.get('APP_DB_PASSWORD'))}))\n")
            psql.chmod(0o755)
            marker = "synthetic-role-password-not-a-real-secret"
            result = subprocess.run(["bash", str(ROOT / "infra/postgres/10-app-role.sh")],
                                    env={**os.environ, "PATH":str(directory)+os.pathsep+os.environ["PATH"],
                                         "FIXTURE_CAPTURE":str(capture), "APP_DB_PASSWORD":marker,
                                         "POSTGRES_USER":"fixture_owner", "POSTGRES_DB":"fixture_database"},
                                    capture_output=True, text=True, timeout=20)
            self.assertEqual(result.returncode, 0)
            observed = json.loads(capture.read_text())
            self.assertNotIn(marker, " ".join(observed["args"]))
            self.assertNotIn(marker, observed["stdin"])
            self.assertTrue(observed["passwordAvailableToGetenv"])
            self.assertIn("\\getenv app_password APP_DB_PASSWORD", observed["stdin"])
            self.assertIn("-X", observed["args"])

    def test_all_external_workflow_actions_are_immutable_and_checkout_does_not_persist_credentials(self):
        for path in (ROOT / ".github/workflows").glob("*.yml"):
            source = path.read_text()
            references = re.findall(r"^\s*-?\s*uses:\s*([^\s#]+)", source, re.MULTILINE)
            self.assertTrue(references, path.name)
            for reference in references:
                self.assertRegex(reference, r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$", path.name)
            for checkout in re.finditer(r"uses: actions/checkout@[^\n]+\n(?P<settings>(?:[ \t]+[^\n]*\n){0,5})", source):
                self.assertIn("persist-credentials: false", checkout.group("settings"), path.name)
            self.assertNotIn("pull_request_target:", source, path.name)

    def test_docker_context_filters_nested_credentials_and_local_verification_artifacts(self):
        if not shutil.which("docker"):
            self.skipTest("Docker is not installed; context filtering was not executed.")
        available = subprocess.run(["docker", "info", "--format", "{{.Driver}}"],
                                   capture_output=True, timeout=20)
        if available.returncode:
            self.skipTest("A usable Docker daemon is unavailable; context filtering was not executed.")
        with tempfile.TemporaryDirectory(prefix="livestar-context-regression-") as temporary:
            context = Path(temporary)
            shutil.copyfile(ROOT / ".dockerignore", context / ".dockerignore")
            (context / "Dockerfile").write_text("FROM scratch\nCOPY . /snapshot/\n")
            forbidden = [".env", "apps/api/.env", "apps/api/src/.env.production.local", ".npmrc",
                         "apps/mobile/android/key.properties", "apps/mobile/android/local.properties",
                         "apps/mobile/android/owner.jks", "nested/OWNER.KEY", "nested/OWNER.PEM",
                         "nested/client.pfx", "artifacts/verification.json", ".git/config",
                         "apps/mobile/android/.gradle/cache", "nested/backups/private.dump.age"]
            allowed = ["package.json", "apps/api/src/main.ts", "apps/api/.env.example"]
            for name in forbidden + allowed:
                path = context / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("synthetic test fixture")
            tag = "livestar-security-context-test:" + uuid4().hex
            container = None
            try:
                built = subprocess.run(["docker", "build", "--quiet", "--tag", tag, str(context)],
                                       capture_output=True, text=True, timeout=60)
                self.assertEqual(built.returncode, 0, built.stderr[-2000:])
                created = subprocess.run(["docker", "create", "--entrypoint", "/not-executed", tag],
                                         capture_output=True, text=True, timeout=20, check=True)
                container = created.stdout.strip()
                exported = subprocess.run(["docker", "export", container], capture_output=True, timeout=30, check=True)
                with tarfile.open(fileobj=io.BytesIO(exported.stdout)) as archive:
                    names = {name.rstrip("/") for name in archive.getnames()}
                for name in forbidden:
                    self.assertNotIn("snapshot/" + name, names, name)
                for name in allowed:
                    self.assertIn("snapshot/" + name, names, name)
            finally:
                if container:
                    subprocess.run(["docker", "rm", container], capture_output=True, timeout=20)
                subprocess.run(["docker", "image", "rm", tag], capture_output=True, timeout=20)


class BackupRecoveryTests(unittest.TestCase):
    def test_restore_selects_the_intended_database_and_single_transaction(self):
        with tempfile.TemporaryDirectory(prefix="livestar-restore-regression-") as temporary:
            directory = Path(temporary)
            binary = directory / "bin"
            binary.mkdir()
            tools = {
                "psql": "print('0')\n",
                "age": "import pathlib,sys\npathlib.Path(sys.argv[sys.argv.index('--output')+1]).write_bytes(b'synthetic dump')\n",
                "pg_restore": "import json,os,sys\nopen(os.environ['RESTORE_ARGUMENT_RECORD'],'w').write(json.dumps(sys.argv[1:]))\n",
            }
            for name, code in tools.items():
                script = binary / name
                script.write_text("#!/usr/bin/env python3\n" + code)
                script.chmod(0o700)
            encrypted = directory / "fixture.dump.age"
            encrypted.write_bytes(b"synthetic encrypted fixture")
            record = directory / "arguments.json"
            env = dict(os.environ, PATH=str(binary) + os.pathsep + os.environ["PATH"],
                       PGDATABASE="recovery_test", PGUSER="fixture_owner",
                       BACKUP_AGE_IDENTITY=str(directory / "unused-test-identity"),
                       RESTORE_ARGUMENT_RECORD=str(record))
            result = subprocess.run(["bash", str(ROOT / "infra/backup/restore.sh"), str(encrypted)],
                                    env=env, capture_output=True, text=True, timeout=20)
            self.assertEqual(result.returncode, 0, result.stderr)
            arguments = json.loads(record.read_text())
            self.assertIn("--dbname=recovery_test", arguments)
            for required in ["--single-transaction", "--exit-on-error", "--no-owner", "--no-password"]:
                self.assertIn(required, arguments)


if __name__ == "__main__":
    unittest.main()
