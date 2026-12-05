#!/usr/bin/env python3
"""Copy supplied archives into a local, topic-sorted PDF directory."""

import argparse
import csv
import hashlib
import os
import re
import tempfile
from contextlib import ExitStack
from pathlib import Path
from zipfile import ZipFile

REPO = Path(__file__).resolve().parents[1]


def destination_name(row):
    title = re.sub(r"[^a-zA-Z0-9]+", "_", row["title"]).strip("_")
    return f"{row['record_id']}_{title[:90]}.pdf"


def checksum(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def copy_member(archive, member, target, expected):
    if target.exists():
        if checksum(target) != expected:
            raise ValueError(f"Existing file has different content: {target}")
        return "existing"
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
        staging = Path(tmp.name)
    try:
        digest = hashlib.sha256()
        with archive.open(member) as source, staging.open("wb") as output:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                output.write(chunk)
                digest.update(chunk)
        if digest.hexdigest() != expected:
            raise ValueError(f"Archive checksum mismatch: {archive.filename} / {member}")
        try:
            os.link(staging, target)
        except FileExistsError:
            if checksum(target) != expected:
                raise ValueError(f"Existing file has different content: {target}") from None
            return "existing"
    finally:
        staging.unlink(missing_ok=True)
    return "copied"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, help="Directory containing the five supplied ZIP files")
    parser.add_argument("--output", type=Path, default=REPO / "private-pdfs")
    parser.add_argument("--manifest", type=Path, default=REPO / "corpus/archive-manifest.csv")
    args = parser.parse_args()

    with args.manifest.open(encoding="utf-8", newline="") as handle:
        rows = [
            row for row in csv.DictReader(handle)
            if row["role"] == "archive candidate"
            and row["match_status"] == "matched"
            and not row["duplicate_file_of"]
        ]

    absent = sorted({row["input"] for row in rows if not (args.archives / row["input"]).is_file()})
    if absent:
        parser.error("Missing archives: " + ", ".join(absent))

    copied = 0
    with ExitStack() as stack:
        archives = {
            name: stack.enter_context(ZipFile(args.archives / name))
            for name in sorted({row["input"] for row in rows})
        }
        for row in rows:
            target = args.output / row["topic"] / destination_name(row)
            state = copy_member(archives[row["input"]], row["archive_member"], target, row["sha256"])
            copied += state == "copied"
    print(f"{copied} copied, {len(rows) - copied} already verified. Output: {args.output}")


if __name__ == "__main__":
    main()
