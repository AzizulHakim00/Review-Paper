"""Verify FedTRACE paper archives against the repository manifest before importing."""
import argparse
import hashlib
import json
import os
import re
import tempfile
import zipfile
from collections import Counter
from pathlib import Path

LIMIT = 25 * 1024 * 1024
ID = re.compile(r"(?:FTD-\d{3}|REF-\d{2}|PROJECT-\d{2})")


def file_key(source, copy=None):
    magic = source.read(8)
    if not magic.startswith(b"%PDF-"):
        return None
    digest = hashlib.sha256(magic)
    size = len(magic)
    if copy:
        copy.write(magic)
    while block := source.read(1024 * 1024):
        size += len(block)
        if size > LIMIT:
            return None
        digest.update(block)
        if copy:
            copy.write(block)
    return digest.hexdigest(), size


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", required=True, type=Path)
    parser.add_argument("--previous-hashes", type=Path)
    parser.add_argument("--inputs", required=True, type=Path, nargs="+")
    parser.add_argument("--verified", required=True, type=Path)
    parser.add_argument("--report", required=True, type=Path)
    args = parser.parse_args()

    data = Path(__file__).resolve().parent / "data"
    manifest = json.loads((data / "pdf-manifest.json").read_text())
    catalog = json.loads((data / "catalog.json").read_text())
    plan = [json.loads(line) for line in args.plan.read_text().splitlines() if line.strip()]
    expected = {key: (entry["sha256"], entry["bytes"]) for key, entry in manifest.items()}
    planned = {row["id"]: (row["sha256"], row["bytes"]) for row in plan}
    by_hash = {value: key for key, value in expected.items()}
    if planned != expected or len(plan) != len(expected) or len(by_hash) != len(expected):
        parser.error("The private import plan and repository manifest disagree or contain duplicates.")
    if any(not ID.fullmatch(key) for key in expected):
        parser.error("The manifest contains invalid paper IDs.")
    prior = None
    if args.previous_hashes:
        prior = {
            (row["sha256"], row["bytes"])
            for line in args.previous_hashes.read_text().splitlines() if line.strip()
            for row in [json.loads(line)]
        }

    files = sorted({
        item for root in args.inputs for item in root.rglob("*")
        if item.is_file() and item.suffix.lower() in {".zip", ".pdf"}
    })
    if any(args.verified.resolve().is_relative_to(root.resolve()) for root in args.inputs):
        parser.error("Choose a verified output directory outside the input directories.")
    args.verified.mkdir(mode=0o700, parents=True, exist_ok=True)
    preferred = {
        (row.get("archive"), row.get("member", row.get("file"))): row["id"] for row in plan
    }
    kept, duplicates, discrepancies, errors = {}, [], [], []
    ignored = Counter()
    archive_names = set()

    def verify(source, location, source_name):
        planned_id = preferred.get(source_name)
        with tempfile.NamedTemporaryFile(dir=args.verified) as temporary:
            proof = file_key(source, temporary)
            verified_id = by_hash.get(proof)
            if planned_id and verified_id != planned_id:
                discrepancies.append({"id": planned_id, "source": location, "actualMatch": verified_id})
            if verified_id is None:
                ignored["unmatched_or_outside_size_limit"] += 1
                return
            if verified_id in kept:
                duplicates.append({"id": verified_id, "source": location})
                return
            target = args.verified / f"{verified_id}.pdf"
            if target.exists():
                with target.open("rb") as stored:
                    if file_key(stored) != proof:
                        raise OSError(f"Existing verified output differs for {verified_id}")
            else:
                temporary.flush()
                os.link(temporary.name, target)
            digest, size = proof
            kept[verified_id] = {"source": location, "sha256": digest, "bytes": size}

    for file in files:
        try:
            if file.suffix.lower() == ".pdf":
                with file.open("rb") as source:
                    verify(source, file.name, (None, file.name))
                continue
            with zipfile.ZipFile(file) as archive:
                archive_names.add(file.name)
                for member in archive.infolist():
                    if member.is_dir() or Path(member.filename).suffix.lower() not in {".pdf", ".tmp"}:
                        continue
                    location = file.name + "::" + member.filename
                    if member.file_size > LIMIT or member.flag_bits & 1:
                        ignored["encrypted_or_over_limit"] += 1
                        continue
                    try:
                        with archive.open(member) as source:
                            verify(source, location, (file.name, member.filename))
                    except (OSError, RuntimeError, zipfile.BadZipFile, NotImplementedError) as error:
                        errors.append({"source": location, "error": str(error)})
        except (OSError, RuntimeError, zipfile.BadZipFile, NotImplementedError) as error:
            errors.append({"source": file.name, "error": str(error)})

    missing = sorted(expected.keys() - kept.keys())
    eligible = {row["id"] for row in catalog}
    archive_candidates = sum(key in eligible for key in kept)
    missing_archives = sorted({row["archive"] for row in plan if row.get("archive")} - archive_names)
    result = {
        "catalogRecords": len(catalog),
        "catalogRecordsWithoutAuditedPdf": len(eligible - expected.keys()),
        "manifestEntries": len(expected),
        "matchedFiles": len(kept),
        "matchedCatalogPapers": archive_candidates,
        "matchedReferenceSamples": sum(key.startswith("REF-") for key in kept),
        "matchedProposals": sum(key.startswith("PROJECT-") for key in kept),
        "matchedBytes": sum(record["bytes"] for record in kept.values()),
        "duplicateSourceCopies": len(duplicates),
        "missing": missing,
        "missingArchives": missing_archives,
        "ignoredInputs": dict(ignored),
        "preferredSourceDiscrepancies": discrepancies,
        "verificationErrors": errors,
        "previousHashEntriesMatchingManifest": len(prior & by_hash.keys()) if prior is not None else None,
        "checksumVerification": "SHA-256 and byte count checked against the repository manifest and private import plan",
        "productionUploadAttempted": False,
        "successfullyUploadedFiles": 0,
        "failedUploads": 0,
        "productionStorageBytes": None,
        "verified": {key: kept[key] for key in sorted(kept)},
        "duplicates": duplicates,
    }
    args.report.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=args.report.parent, delete=False) as output:
        json.dump(result, output, indent=2, ensure_ascii=False)
        output.write("\n")
        os.replace(output.name, args.report)
    print(json.dumps({key: value for key, value in result.items() if key not in {"verified", "duplicates"}}, indent=2))
    return bool(missing or errors or discrepancies or missing_archives)


if __name__ == "__main__":
    raise SystemExit(main())
