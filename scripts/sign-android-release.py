#!/usr/bin/env python3
"""Sign verified CI Android releases with an owner key kept outside public source."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import ssl
import subprocess
import zipfile
from datetime import datetime, timezone
from pathlib import Path


def digest(path: Path) -> str:
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def run(arguments: list[str]) -> str:
    # Some JRE packages include the official JDK signing module without its
    # command-line launcher. Invoke that same module rather than installing a
    # second JDK or substituting a different signing implementation.
    if arguments[0] == "jarsigner" and shutil.which("jarsigner") is None:
        arguments = ["java", "-m", "jdk.jartool/sun.security.tools.jarsigner.Main", *arguments[1:]]
    result = subprocess.run(arguments, capture_output=True, text=True, timeout=180, check=False)
    if result.returncode:
        raise RuntimeError(Path(arguments[0]).name + " failed: " + (result.stderr or result.stdout)[-500:])
    return result.stdout + result.stderr


def certificate_digest(output: str) -> str:
    match = re.search(r"-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----", output)
    assert match is not None, "The signer certificate could not be read."
    return hashlib.sha256(ssl.PEM_cert_to_DER_cert(match.group(0))).hexdigest()


def verified_input(directory: Path, suffix: str, commit: str) -> Path:
    receipt = json.loads((directory / "verification.json").read_text())
    source = directory / receipt["artifact"]
    assert source.parent.resolve() == directory.resolve() and source.suffix == suffix
    assert (directory / "source-commit.txt").read_text().strip() == commit, "Unexpected build commit."
    assert source.is_file() and digest(source) == receipt["sha256"], "CI artifact hash mismatch."
    assert receipt.get("debuggable") is False and receipt.get("signed") is False
    with zipfile.ZipFile(source) as archive:
        assert archive.testzip() is None
        assert not any(name.endswith((".jks", ".keystore", ".p12")) for name in archive.namelist())
    return source


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--aab-dir", type=Path, required=True)
    parser.add_argument("--apk-dir", type=Path, required=True)
    parser.add_argument("--expected-commit", required=True)
    parser.add_argument("--keystore", type=Path, required=True)
    parser.add_argument("--password-file", type=Path, required=True)
    parser.add_argument("--alias", default="livestar-upload")
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    assert len(args.expected_commit) == 40 and all(c in "0123456789abcdef" for c in args.expected_commit)
    assert args.keystore.is_file() and args.password_file.is_file()
    aab = verified_input(args.aab_dir, ".aab", args.expected_commit)
    apk = verified_input(args.apk_dir, ".apk", args.expected_commit)
    signer = args.apk_dir / "tools/apksigner.jar"
    provenance = json.loads((args.apk_dir / "tools/provenance.json").read_text())
    assert signer.is_file() and digest(signer) == provenance["sha256"], "Signing tool hash mismatch."
    args.output_dir.mkdir(parents=True, exist_ok=True)
    signed_aab = args.output_dir / "LiveStar-Google-Play.aab"
    signed_apk = args.output_dir / "LiveStar-Android-arm64.apk"
    assert not signed_aab.exists() and not signed_apk.exists(), "Use an empty output directory."
    key = ["-keystore", str(args.keystore), "-storepass:file", str(args.password_file)]
    certificate = run(["keytool", "-exportcert", "-rfc", *key, "-alias", args.alias])
    certificate_hash = certificate_digest(certificate)
    run(["jarsigner", *key, "-digestalg", "SHA-256", "-sigalg", "SHA256withRSA",
         "-signedjar", str(signed_aab), str(aab), args.alias])
    verified = run(["jarsigner", "-verify", "-verbose", "-certs", str(signed_aab)])
    assert "jar verified." in verified, "The release bundle signature did not verify."
    run(["java", "-jar", str(signer), "sign", "--ks", str(args.keystore),
         "--ks-pass", "file:" + str(args.password_file), "--ks-key-alias", args.alias,
         "--out", str(signed_apk), str(apk)])
    apk_verification = run(["java", "-jar", str(signer), "verify", "--verbose",
                            "--print-certs", str(signed_apk)])
    assert certificate_hash in apk_verification.lower().replace(":", ""), "APK signer mismatch."
    assert "Verified using v2 scheme (APK Signature Scheme v2): true" in apk_verification
    # Confirm that the AAB uses the same upload identity as the APK.
    aab_certificate = run(["keytool", "-printcert", "-rfc", "-jarfile", str(signed_aab)])
    assert certificate_digest(aab_certificate) == certificate_hash
    receipt = {
        "sourceCommit": args.expected_commit,
        "applicationId": "com.livestar.live",
        "versionName": "0.5.0",
        "versionCode": 5,
        "signed": True,
        "debugSigned": False,
        "uploadCertificateSha256": certificate_hash,
        "privateKeyIncluded": False,
        "googlePlayPublished": False,
        "physicalDeviceTested": False,
        "signedAt": datetime.now(timezone.utc).isoformat(),
        "files": [{"name": path.name, "bytes": path.stat().st_size, "sha256": digest(path)}
                  for path in (signed_aab, signed_apk)],
    }
    (args.output_dir / "android-signing-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    (args.output_dir / "SHA256SUMS.txt").write_text(
        "".join(row["sha256"] + "  " + row["name"] + "\n" for row in receipt["files"]))
    print(json.dumps(receipt, indent=2))


if __name__ == "__main__":
    main()
