"""Database package — resolve live engine/session lazily after SQLite fallback swaps."""

from .models import Clinic, ClinicUser, Patient, BiomarkerPanel, PanelValue


def __getattr__(name: str):
    if name in {"Base", "get_db", "engine", "AsyncSessionLocal", "DATABASE_URL", "configure_engine", "ensure_runtime_engine", "lifespan_db"}:
        from . import database as dbmod
        return getattr(dbmod, name)
    raise AttributeError(name)


__all__ = [
    "Base",
    "get_db",
    "engine",
    "AsyncSessionLocal",
    "Clinic",
    "ClinicUser",
    "Patient",
    "BiomarkerPanel",
    "PanelValue",
]
