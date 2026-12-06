"""Import audited paper PDFs from a read-only folder into the persistent desk."""
import argparse
import hashlib
import json
import os
import re
import tempfile
import zipfile
from pathlib import Path

LIMIT = 25 * 1024 * 1024
BUF = 1024 * 1024


def copy_and_hash(source, destination):
    digest = hashlib.sha256()
    magic = source.read(8)
    if not magic.startswith(b"%PDF-"):
        return None
    digest.update(magic)
    destination.write(magic)
    size = len(magic)
    while chunk := source.read(BUF):
        size += len(chunk)
        if size > LIMIT:
            return None
        digest.update(chunk)
        destination.write(chunk)
    return digest.hexdigest()


def write_json(path, payload):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode="w", encoding="utf-8") as handle:
        tmp = Path(handle.name)
        json.dump(payload, handle, ensure_ascii=False)
    try:
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def ingest(source, label, destination, by_hash, catalog_ids, existing_hashes):
    with tempfile.NamedTemporaryFile(dir=destination, delete=False) as out:
        temp = Path(out.name)
        try:
            checksum = copy_and_hash(source, out)
        except BaseException:
            out.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        if checksum is None:
            return "skipped", {"file": label, "reason": "Invalid PDF or larger than 25 MB"}
        known = by_hash.get(checksum)
        tagged = re.match(r"^(FTD-\d{3})(?:[_. -]|$)", label.rsplit("/", 1)[-1], re.IGNORECASE)
        paper_id = known if known else (tagged[1].upper() if tagged else None)
        if paper_id not in catalog_ids or (not known and paper_id in existing_hashes):
            return "skipped", {"file": label, "reason": "No matching audited checksum or available FTD ID"}
        target = destination / f"{paper_id}.pdf"
        sidecar = destination / f"{paper_id}.pdf.json"
        if target.exists():
            with target.open("rb") as pdf:
                if hashlib.file_digest(pdf, "sha256").hexdigest() != checksum:
                    return "skipped", {"file": label, "reason": f"{paper_id} already has a different PDF"}
            status = "existing"
        else:
            try:
                os.link(temp, target)
            except FileExistsError:
                return "skipped", {"file": label, "reason": f"{paper_id} changed during import"}
            status = "imported"
        if not sidecar.exists():
            write_json(sidecar, {"httpMetadata": {"contentType": "application/pdf"}, "customMetadata": {"sha256": checksum}})
        return status, {"id": paper_id, "file": label}
    finally:
        temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--imports", type=Path, default=Path("/imports/papers"))
    parser.add_argument("--data", type=Path, default=Path(os.environ.get("WORKSPACE_DATA_DIR", "/data")))
    args = parser.parse_args()
    state = args.data
    destination = state / "papers"
    destination.mkdir(parents=True, exist_ok=True)
    base = Path(__file__).resolve().parent / "data"
    manifest = json.loads((base / "pdf-manifest.json").read_text(encoding="utf-8"))
    catalog_ids = set(manifest) | {row["id"] for row in json.loads((base / "catalog.json").read_text(encoding="utf-8"))}
    by_hash = {value["sha256"]: paper_id for paper_id, value in manifest.items()}
    report = {"imported": [], "existing": [], "skipped": [], "archives": 0}
    for file in sorted(args.imports.glob("*")):
        if not file.is_file():
            continue
        try:
            if file.suffix.lower() == ".zip":
                with zipfile.ZipFile(file) as archive:
                    report["archives"] += 1
                    for member in archive.infolist():
                        if member.is_dir() or member.flag_bits & 1 or member.file_size > LIMIT:
                            continue
                        if Path(member.filename).suffix.lower() not in {".pdf", ".tmp"}:
                            continue
                        with archive.open(member) as source:
                            status, detail = ingest(source, member.filename, destination, by_hash, catalog_ids, manifest)
                        report[status].append(detail)
            elif file.suffix.lower() == ".pdf":
                with file.open("rb") as source:
                    status, detail = ingest(source, file.name, destination, by_hash, catalog_ids, manifest)
                report[status].append(detail)
        except (OSError, zipfile.BadZipFile, NotImplementedError) as error:
            report["skipped"].append({"file": file.name, "reason": str(error)})
    summary = {k: len(report[k]) for k in ("imported", "existing", "skipped")}
    print(f"PDF import: {summary['imported']} added, {summary['existing']} already stored, {summary['skipped']} skipped.")
    if any(summary.values()) or report["archives"]:
        write_json(state / "import-report.json", report)
        for item in report["skipped"][:5]:
            print(f"  {item['file']}: {item['reason']}")
    else:
        print("Copy the paper ZIPs or PDFs into imports/papers and run import again.")


if __name__ == "__main__":
    main()
