"""Cross-platform helper to package SharedDomainLayer (shared/ + data/ + Linux x86_64 h3==4.5.1)."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path


def build_layer(artifacts_dir: Path) -> None:
    repo_root = Path(__file__).resolve().parent.parent.parent
    python_dir = artifacts_dir / "python"
    python_dir.mkdir(parents=True, exist_ok=True)

    # Install Linux x86_64 Python 3.12 wheels so Windows builds run cleanly on AWS Lambda
    subprocess.check_call(
        [
            sys.executable,
            "-m",
            "pip",
            "install",
            "--platform",
            "manylinux2014_x86_64",
            "--python-version",
            "3.12",
            "--implementation",
            "cp",
            "--only-binary=:all:",
            "--upgrade",
            "--target",
            str(python_dir),
            "-r",
            str(Path(__file__).resolve().parent / "requirements.txt"),
        ]
    )

    for folder in ("shared", "data"):
        src = repo_root / folder
        dst = python_dir / folder
        if dst.exists():
            shutil.rmtree(dst)
        shutil.copytree(src, dst, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent
    build_layer(target)
