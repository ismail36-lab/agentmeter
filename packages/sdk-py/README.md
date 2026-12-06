# meterix (Python SDK)

Official lightweight Python SDK for **Meterix** (`https://meterix.dev`). Zero external dependencies (uses Python stdlib `urllib`).

## Installation

```bash
pip install meterix
```

## Configuration

Set your environment variables:

```bash
export METERIX_API_KEY="mx_live_..."
export METERIX_ENDPOINT="https://meterix.dev/api/v1/telemetry"
```

> **Note:** Legacy `AGENTMETER_API_KEY` and `AGENTMETER_ENDPOINT` environment variables remain supported as deprecated aliases.

## Quick Start

```python
from meterix import Meterix

meter = Meterix(api_key="mx_live_...")

meter.log_usage(
    model="gpt-4o",
    prompt_tokens=1250,
    completion_tokens=480,
    metadata={"environment": "production", "agent_name": "SupportAgent"},
)
```
