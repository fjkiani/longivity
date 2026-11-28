#!/usr/bin/env python3
"""
Prod/router smoke — no network secrets.

Runs the Wave 20 focused pytest suite that hits:
  - /api/v1/longevity/healthz
  - patient assessment
  - longitudinal payload wrap
  - clinical_profile GET/PUT
  - evidence NON_SYNTHESIZED mapping
  - demo_seed ≥4 PatientStates after reset

Usage:
  python3 scripts/prod_smoke.py
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    cmd = [
        sys.executable,
        "-m",
        "pytest",
        "tests/test_wave20_prod_smoke_cohesion.py",
        "-q",
        "--tb=short",
    ]
    print(" ".join(cmd))
    result = subprocess.run(cmd, cwd=ROOT)
    return int(result.returncode)


if __name__ == "__main__":
    raise SystemExit(main())
