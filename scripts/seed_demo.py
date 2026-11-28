"""
Demo seed script — creates disease-domain patients with engine-validated biomarker profiles.

Usage:
    python scripts/seed_demo.py
    python scripts/seed_demo.py --reset
    python scripts/seed_demo.py --dry-run
"""
from __future__ import annotations

import argparse
import asyncio
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
logger = logging.getLogger("seed_demo")


async def _run(reset: bool, dry_run: bool) -> None:
    from longivity.db.database import ensure_runtime_engine, lifespan_db
    from longivity.services.demo_seed import (
        DEMO_EMAIL,
        DEMO_PASSWORD,
        DEMO_CLINIC_NAME,
        DEMO_PATIENTS,
        seed_demo_data,
    )

    # Ensure tables exist
    await ensure_runtime_engine()
    from longivity.db.database import engine
    from longivity.db.models import Base as ModelBase

    async with engine.begin() as conn:
        await conn.run_sync(ModelBase.metadata.create_all)

    result = await seed_demo_data(
        reset=reset,
        dry_run=dry_run,
        compute_intelligence=not dry_run,
    )
    logger.info("=" * 50)
    logger.info("Demo seed complete.")
    logger.info("  Login: %s", DEMO_EMAIL)
    logger.info("  Password: %s", DEMO_PASSWORD)
    logger.info("  Clinic: %s", DEMO_CLINIC_NAME)
    logger.info("  Patients: %s (created=%s)", result.get("patient_count"), result.get("created"))
    logger.info("=" * 50)


def main():
    parser = argparse.ArgumentParser(description="Seed demo patients")
    parser.add_argument("--reset", action="store_true", help="Wipe and re-seed demo patients")
    parser.add_argument("--dry-run", action="store_true", help="Print what would be created without writing")
    args = parser.parse_args()
    asyncio.run(_run(reset=args.reset, dry_run=args.dry_run))


if __name__ == "__main__":
    main()
