"""Zero-dependency .env loader for the FinPilot Personal CA service."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Optional


def load_env(env_path: Optional[str | Path] = None) -> Optional[Path]:
    """Load key=value pairs from .env into os.environ without overwriting existing vars.

    Precedence when env_path is omitted (highest to lowest):
      1. Existing process environment variables
      2. nidhish/.env
      3. <repo_root>/.env

    Both files are checked in precedence order so keys placed in root .env are
    still discovered even when a partial nidhish/.env also exists.
    """
    candidates = (
        [Path(env_path)]
        if env_path is not None
        else [
            Path(__file__).resolve().parent / ".env",
            Path(__file__).resolve().parent.parent / ".env",
        ]
    )

    first_loaded: Optional[Path] = None
    for candidate in candidates:
        try:
            if not candidate.is_file():
                continue
            raw = candidate.read_text(encoding="utf-8")
            for line in raw.splitlines():
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                if stripped.startswith("export "):
                    stripped = stripped[7:].strip()
                if "=" not in stripped:
                    continue
                key, val = stripped.split("=", 1)
                key = key.strip()
                val = val.strip()
                if (
                    len(val) >= 2
                    and ((val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'"))
                ):
                    val = val[1:-1]
                if key:
                    os.environ.setdefault(key, val)
            if first_loaded is None:
                first_loaded = candidate
        except OSError:
            # Non-blocking: missing or unreadable .env must never crash startup
            continue
    return first_loaded
