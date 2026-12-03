"""The artifact validator extracts real manifest versions before owner signing."""
from __future__ import annotations

import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("android_artifacts", ROOT / "scripts/check-android-artifacts.py")
ARTIFACTS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ARTIFACTS)

BADGING = """package: name='com.livestar.live' versionCode='6' versionName='0.5.1'
sdkVersion:'26'
targetSdkVersion:'36'
application-debuggable
"""
PERMISSIONS = "\n".join("uses-permission: name='android.permission." + name + "'"
                        for name in ["INTERNET", "CAMERA", "RECORD_AUDIO"])
MANIFEST = "android:usesCleartextTraffic=false\nandroid:allowBackup=false"


class ArtifactVersionTests(unittest.TestCase):
    def test_apk_badging_versions_are_preserved_for_signing(self):
        metadata = ARTIFACTS.parse_metadata(BADGING, PERMISSIONS, MANIFEST, "Android Debug", "com.livestar.live")
        self.assertEqual(metadata["versionName"], "0.5.1")
        self.assertEqual(metadata["versionCode"], 6)
        self.assertIs(type(metadata["versionCode"]), int)

    def test_release_apk_keeps_version_without_weakening_release_checks(self):
        metadata = ARTIFACTS.parse_metadata(BADGING.replace("application-debuggable", ""), PERMISSIONS,
                                           MANIFEST, "Unsigned", "com.livestar.live", release=True)
        self.assertEqual((metadata["versionName"], metadata["versionCode"]), ("0.5.1", 6))
        self.assertFalse(metadata["debuggable"])
        with self.assertRaisesRegex(ARTIFACTS.VerificationError, "must not be debuggable"):
            ARTIFACTS.parse_metadata(BADGING, PERMISSIONS, MANIFEST, "Unsigned", "com.livestar.live", release=True)

    def test_apk_missing_version_fields_are_rejected(self):
        for field in ["versionName='0.5.1'", "versionCode='6'"]:
            with self.subTest(field=field):
                with self.assertRaisesRegex(ARTIFACTS.VerificationError, "version"):
                    ARTIFACTS.parse_metadata(BADGING.replace(field, ""), PERMISSIONS, MANIFEST,
                                             "Android Debug", "com.livestar.live")

    def test_manifest_versions_are_normalized_and_invalid_values_refused(self):
        self.assertEqual(ARTIFACTS.parse_version("0.5.1", "6"), {"versionName": "0.5.1", "versionCode": 6})
        for name, code in [(None, "6"), ("", "6"), ("0.5.1\n", "6"), ("0.5.1", None),
                           ("0.5.1", "0"), ("0.5.1", "-1"), ("0.5.1", "6.0"),
                           ("0.5.1", "2100000001")]:
            with self.subTest(name=name, code=code):
                with self.assertRaisesRegex(ARTIFACTS.VerificationError, "version"):
                    ARTIFACTS.parse_version(name, code)


if __name__ == "__main__":
    unittest.main()
