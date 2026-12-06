# meterix (TypeScript / Node.js SDK)

Official async buffered TypeScript SDK for **Meterix** (`https://meterix.dev`).

## Installation

```bash
npm install meterix
```

## Configuration

Set your environment variables:

```bash
METERIX_API_KEY=mx_live_...
METERIX_ENDPOINT=https://meterix.dev/api/v1/telemetry
```

> **Note:** Legacy `AGENTMETER_API_KEY` and `AGENTMETER_ENDPOINT` environment variables remain supported as deprecated aliases.

## Quick Start

```ts
import { MeterixClient } from "meterix";

const meter = new MeterixClient({
  apiKey: process.env.METERIX_API_KEY,
});

meter.logUsage({
  model: "gpt-4o",
  promptTokens: 1500,
  completionTokens: 450,
  metadata: { environment: "production", agent_name: "SupportAgent" },
});

await meter.flush();
```
