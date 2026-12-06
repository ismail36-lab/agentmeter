"""
Backward-compatible root shim for the Meterix Python SDK package
located at `packages/sdk-py/src/meterix`.
"""

import os
import sys

_SDK_SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "packages", "sdk-py", "src")
if _SDK_SRC not in sys.path:
    sys.path.insert(0, _SDK_SRC)

from meterix import AgentMeter, Meterix, MeterixSession, MeterixTrace  # noqa: E402

__all__ = ["Meterix", "MeterixSession", "MeterixTrace", "AgentMeter"]
