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
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path


class VerificationError(ValueError):
    pass


def require(condition: bool, message: str) -> None:
    # Trust checks must also execute when Python is invoked with -O.
    if not condition:
        raise VerificationError(message)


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
        # Signing tools operate on private credentials; their raw output must
        # not be copied into delivery receipts or shared terminal logs.
        raise RuntimeError(Path(arguments[0]).name + " failed (exit " + str(result.returncode) + ").")
    return result.stdout + result.stderr


def certificate_digest(output: str) -> str:
    match = re.search(r"-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----", output)
    require(match is not None, "The signer certificate could not be read.")
    return hashlib.sha256(ssl.PEM_cert_to_DER_cert(match.group(0))).hexdigest()


def release_version(receipt: dict) -> dict:
    name = receipt.get("versionName")
    code = receipt.get("versionCode")
    require(isinstance(name, str) and 0 < len(name) <= 128 and name == name.strip()
            and re.search(r"[\x00-\x1f\x7f]", name) is None,
            "A verified release version name is required.")
    require(type(code) is int or (isinstance(code, str) and re.fullmatch(r"[1-9][0-9]*", code) is not None),
            "A verified positive integer release version code is required.")
    code = int(code)
    require(0 < code <= 2_100_000_000, "The verified release version code is out of range.")
    return {"versionName": name, "versionCode": code}


def matching_release_version(aab_receipt: dict, apk_receipt: dict) -> dict:
    aab_version, apk_version = release_version(aab_receipt), release_version(apk_receipt)
    require(aab_version == apk_version, "The verified APK and AAB release versions must match.")
    return aab_version


def verified_input_with_receipt(directory: Path, suffix: str, commit: str) -> tuple[Path, dict]:
    receipt = json.loads((directory / "verification.json").read_text())
    source = directory / receipt["artifact"]
    require(source.resolve().parent == directory.resolve() and source.suffix == suffix,
            "The artifact must be a direct file inside its verified input directory.")
    require((directory / "source-commit.txt").read_text().strip() == commit, "Unexpected build commit.")
    require(source.is_file() and digest(source) == receipt["sha256"], "CI artifact hash mismatch.")
    require(receipt.get("debuggable") is False and receipt.get("signed") is False,
            "Only an unsigned release artifact may be signed.")
    release_version(receipt)
    with zipfile.ZipFile(source) as archive:
        require(archive.testzip() is None, "The release archive is corrupt.")
        require(not any(name.lower().endswith((".jks", ".keystore", ".p12", ".pfx", ".pem", ".key"))
                        for name in archive.namelist()), "Credential material must not be packaged.")
    return source, receipt


def verified_input(directory: Path, suffix: str, commit: str) -> Path:
    return verified_input_with_receipt(directory, suffix, commit)[0]


def verified_signer(directory: Path, trusted_sha256: str) -> Path:
    require(re.fullmatch(r"[0-9a-f]{64}", trusted_sha256) is not None,
            "An independently trusted lowercase SHA-256 signing-tool pin is required.")
    signer = directory / "tools/apksigner.jar"
    provenance = json.loads((directory / "tools/provenance.json").read_text())
    require(signer.is_file() and signer.resolve().parent == (directory / "tools").resolve(),
            "The signing tool must be a direct file inside its tools directory.")
    # Adjacent metadata is useful provenance, but an attacker can replace it
    # with the JAR. The independent operator-supplied pin is the trust root.
    require(provenance.get("sha256") == trusted_sha256 and digest(signer) == trusted_sha256,
            "Signing tool does not match the independently trusted SHA-256 pin.")
    return signer


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--aab-dir", type=Path, required=True)
    parser.add_argument("--apk-dir", type=Path, required=True)
    parser.add_argument("--expected-commit", required=True)
    parser.add_argument("--apksigner-sha256", required=True,
                        help="SHA-256 from an independently trusted official Android SDK installation; not from this artifact's metadata.")
    parser.add_argument("--keystore", type=Path, required=True)
    parser.add_argument("--password-file", type=Path, required=True)
    parser.add_argument("--alias", default="livestar-upload")
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    require(re.fullmatch(r"[0-9a-f]{40}", args.expected_commit) is not None, "Expected a full lowercase Git commit ID.")
    aab, aab_receipt = verified_input_with_receipt(args.aab_dir, ".aab", args.expected_commit)
    apk, apk_receipt = verified_input_with_receipt(args.apk_dir, ".apk", args.expected_commit)
    version = matching_release_version(aab_receipt, apk_receipt)
    signer = verified_signer(args.apk_dir, args.apksigner_sha256)
    require(args.keystore.is_file() and args.password_file.is_file(), "Private signing inputs are missing.")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    signed_aab = args.output_dir / "LiveStar-Google-Play.aab"
    signed_apk = args.output_dir / "LiveStar-Android-arm64.apk"
    require(not signed_aab.exists() and not signed_apk.exists(), "Use an empty output directory.")
    key = ["-keystore", str(args.keystore), "-storepass:file", str(args.password_file)]
    certificate = run(["keytool", "-exportcert", "-rfc", *key, "-alias", args.alias])
    certificate_hash = certificate_digest(certificate)
    run(["jarsigner", *key, "-digestalg", "SHA-256", "-sigalg", "SHA256withRSA",
         "-signedjar", str(signed_aab), str(aab), args.alias])
    verified = run(["jarsigner", "-verify", "-verbose", "-certs", str(signed_aab)])
    require("jar verified." in verified, "The release bundle signature did not verify.")
    run(["java", "-jar", str(signer), "sign", "--ks", str(args.keystore),
         "--ks-pass", "file:" + str(args.password_file), "--ks-key-alias", args.alias,
         "--out", str(signed_apk), str(apk)])
    apk_verification = run(["java", "-jar", str(signer), "verify", "--verbose",
                            "--print-certs", str(signed_apk)])
    require(certificate_hash in apk_verification.lower().replace(":", ""), "APK signer mismatch.")
    require("Verified using v2 scheme (APK Signature Scheme v2): true" in apk_verification,
            "The APK must have a verified v2 signature.")
    # Confirm that the AAB uses the same upload identity as the APK.
    aab_certificate = run(["keytool", "-printcert", "-rfc", "-jarfile", str(signed_aab)])
    require(certificate_digest(aab_certificate) == certificate_hash, "AAB and APK signer identities must match.")
    receipt = {
        "sourceCommit": args.expected_commit,
        "applicationId": "com.livestar.live",
        **version,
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
    try:
        main()
    except (VerificationError, OSError, json.JSONDecodeError, zipfile.BadZipFile,
            subprocess.TimeoutExpired, RuntimeError, KeyError, TypeError) as error:
        message = str(error) if isinstance(error, (VerificationError, RuntimeError)) else type(error).__name__
        print("Android signing refused: " + message, file=sys.stderr)
        raise SystemExit(1) from None
