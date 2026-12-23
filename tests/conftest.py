"""Gemeinsame Einrichtung der Tests."""

import pytest


@pytest.fixture(autouse=True)
def _eigene_integrationen(enable_custom_integrations):
    """Laedt die Integration aus custom_components."""
