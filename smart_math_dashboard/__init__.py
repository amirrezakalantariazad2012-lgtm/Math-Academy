"""SmartMathDashboard package."""

from importlib import import_module
from typing import Any

__all__ = ["SmartMathDashboard", "CARD_DATA"]


def __getattr__(name: str) -> Any:
    if name in __all__:
        mod = import_module(".dashboard", __name__)
        return getattr(mod, name)
    raise AttributeError(name)
