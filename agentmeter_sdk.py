"""
AgentMeter / Meterix Python SDK (Deprecated Compatibility Module)
------------------------------------------------------------------
Deprecated alias for `meterix` / `meterix_sdk`. Migrate imports to `from meterix import Meterix`.
"""

import warnings

warnings.warn(
    "agentmeter_sdk is deprecated. Please migrate to `from meterix import Meterix`.",
    DeprecationWarning,
    stacklevel=2,
)

from meterix_sdk import AgentMeter, Meterix, MeterixSession, MeterixTrace  # noqa: E402

__all__ = ["AgentMeter", "Meterix", "MeterixSession", "MeterixTrace"]
