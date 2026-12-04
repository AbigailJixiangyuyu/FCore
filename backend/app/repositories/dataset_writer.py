"""Serialize a dataset package using the demo's interaction CSV format."""

import csv
import filecmp
import json
from itertools import count
from pathlib import Path
from tempfile import TemporaryDirectory

from app.schemas.analysis import DatasetManifest


def write_dataset(output_dir: Path, files: dict, *, indent: int | None = None) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    json_options = {"separators": (",", ":")} if indent is None else {"indent": indent}
    for filename, payload in files.items():
        path = output_dir / filename
        if filename.endswith(".csv"):
            with path.open("w", encoding="utf-8", newline="") as stream:
                writer = csv.DictWriter(
                    stream, fieldnames=["u", "v", "t"]
                )
                writer.writeheader()
                writer.writerows(payload)
        else:
            path.write_text(
                json.dumps(payload, ensure_ascii=False, **json_options) + "\n",
                encoding="utf-8",
            )


def _same_files(staged: Path, existing: Path, names) -> bool:
    for name in names:
        path = existing / name
        if not path.is_file() or not filecmp.cmp(staged / name, path, shallow=False):
            return False
    return True


def publish_dataset(data_dir: Path, dataset_id: str, files: dict) -> str:
    """Publish atomically and reuse an identical package when an import is retried."""
    data_dir.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".import-", dir=data_dir) as staging:
        package = Path(staging) / "package"
        write_dataset(package, files)
        # Existing imports keep their published URLs when the same file is uploaded again.
        for previous in data_dir.glob("imported-" + "[0-9a-f]" * 24 + "/manifest.json"):
            saved = DatasetManifest.model_validate_json(previous.read_bytes())
            if saved.model_copy(update={"dataset_id": dataset_id}).model_dump() != files["manifest.json"]:
                continue
            if _same_files(package, previous.parent, (name for name in files if name != "manifest.json")):
                return saved.dataset_id
        for number in count(1):
            candidate = dataset_id if number == 1 else f"{dataset_id}-{number}"
            destination = data_dir / candidate
            if number > 1:
                manifest = {**files["manifest.json"], "dataset_id": candidate}
                write_dataset(package, {"manifest.json": manifest})
            try:
                package.rename(destination)
                return candidate
            except OSError:
                if not destination.is_dir():
                    raise
            if _same_files(package, destination, files):
                return candidate
