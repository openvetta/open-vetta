# @vetta/agent-core

Single-turn agent execution kernel with tool execution and event streaming. Built on `@vetta/ai`.

## Package Boundary

### What It Owns

- one turn's model-call and tool-call loop
- tool input validation, authorization hand-off, and execution
- structured execution events and the turn result
- steering, continuation, and queued-context intake inside a turn
- execution limits, checkpoints, and cancellation

### What It Does Not Own

- Session lifecycle, persistence, turn admission, or queues across turns (owned by `@vetta/runtime-core`)
- provider implementations
- terminal rendering
- business application workflows

### Who Depends On It

- [packages/runtime-core](../runtime-core)
- [packages/coding-agent](../coding-agent)
- [packages/runtime-telemetry](../runtime-telemetry)

## Installation

```bash
npm install @vetta/agent-core
```

## Quick Start

```typescript
import { Type } from "@sinclair/typebox";
import { adaptLegacyAssistantMessageStream, getModel, streamSimple } from "@vetta/ai";
import { runAgentTurn } from "@vetta/agent-core";

const model = getModel("anthropic", "claude-sonnet-4-20250514");
const echoTool = {
  name: "echo",
  description: "Echo a value",
  inputSchema: Type.Object({ value: Type.String() }),
  async execute(input, context) {
    return { content: [{ type: "text", text: input.value }], details: { value: input.value } };
  },
};

const run = runAgentTurn({
  messages: [{ role: "user", content: "Hello!", timestamp: Date.now() }],
  resolveTools: async () => [echoTool],
  resolveModelCall: async ({ messages }) => ({
    callId: "call-1",
    snapshotId: "snapshot-1",
    response: adaptLegacyAssistantMessageStream(
      streamSimple(model, { systemPrompt: "You are a helpful assistant.", messages: [...messages] }),
      model,
    ),
  }),
  toolPolicy: { authorize: async () => undefined },
  limits: { maxModelCalls: 10, maxToolCalls: 10, maxRecoveryAttempts: 2, checkpointTimeoutMs: 300_000 },
  signal: new AbortController().signal,
});

for await (const event of run.events) {
  if (event.type === "model_event" && event.event.type === "text_delta") {
    process.stdout.write(event.event.delta);
  }
}

const result = await run.result;
```

## Core Concepts

### One Turn, One Run

`runAgentTurn(request)` executes a single turn: it repeatedly resolves the model call, validates and runs any
tool calls, and stops when the model answers without tool calls, a limit is hit, input is exhausted, or the run
fails or is aborted. The host owns the conversation history, persistence, queues across turns, and the system
prompt; it passes the current `messages` in and receives the new `messages` back in `AgentRunResult`.

### Request

| Field | Purpose |
|---|---|
| `messages` | Conversation view for this turn |
| `resolveTools` | Resolves the tool set for each model call |
| `resolveModelCall` | Opens the provider stream for a model call (`ModelStreamResponse`) |
| `toolPolicy.authorize` | Host approval before a tool runs |
| `checkpoint` | Optional host checkpoint before model calls and around assistant results/errors |
| `takeSteeringMessages` | User interruptions; remaining tools in the batch are skipped |
| `hasPendingSteering` | Probe used by tools to yield before side effects |
| `takeContinuationMessages` | Continuation input collected only after a natural stop |
| `takeContextMessages` | Supplementary context collected between tool batches |
| `limits` | `maxModelCalls`, `maxToolCalls`, `maxRecoveryAttempts`, `checkpointTimeoutMs`, `deadlineMs` |
| `signal` | Cancellation |
| `observer` | Synchronous event observer; failures become `diagnostic` events |

### Events

| Event | Description |
|---|---|
| `run_start` | Run begins |
| `model_call_start` | Provider call opens |
| `model_event` | Raw provider stream event (`text_delta`, `toolcall_delta`, ...) |
| `model_call_finish` | Provider call settled (`completed` or `failed`) |
| `assistant_message` | Complete assistant message, with structured `failure` if available |
| `input_message` | Steering, continuation, or context message appended mid-run |
| `tool_validation` | Tool input validation outcome |
| `tool_execution_start` / `tool_execution_update` / `tool_execution_phase` / `tool_execution_finish` | Tool lifecycle |
| `diagnostic` | Observer failure notice |
| `run_finish` | Terminal event carrying `AgentRunResult` |

### Result

`AgentRunResult.status` is one of `completed`, `max_model_calls`, `max_tool_calls`, `recovery_exhausted`,
`aborted`, or `failed`. It also carries `messages`, `modelCalls`, `toolCalls`, `recoveryAttempts`,
`lastAssistantMessage`, and a structured `failure` when the run did not complete.

## Tools

Tools are `RuntimeToolDefinition` values:

```typescript
const readFileTool = {
  name: "read_file",
  description: "Read a file's contents",
  inputSchema: Type.Object({ path: Type.String() }),
  async execute(input, context) {
    const content = await fs.readFile(input.path, "utf-8");
    context.onUpdate({ content: [{ type: "text", text: "Reading..." }], details: {} });
    return { content: [{ type: "text", text: content }], details: { path: input.path } };
  },
};
```

`context` exposes `toolCallId`, the triggering `messages`, `signal`, `onUpdate`, `reportPhase`, and
`throwIfSuperseded`.

- **Throw** to report a tool failure. Thrown errors become `isError: true` tool results.
- Throw `AgentToolExecutionError` with `{ code, retryable, metadata }` details to preserve structured error
  information in the tool result.
- Throw `ToolCallSupersededError` when a queued user message arrived before a side effect; the engine turns it
  into the standard skipped result.
- Return `isError: true` in the result for protocol-level errors that should not throw.

## Steering and Continuation

- Steering messages are collected before each model call and between tools. When steering arrives, remaining
  tool calls in the batch are skipped with an error result and the messages are appended before the next model
  call.
- Continuation messages are collected only after the model reaches a natural stop with no tool calls and no
  steering.
- Context messages are collected after a completed tool batch without skipping tools; they are not collected at
  the end of a turn.

## Limits and Checkpoints

`validateAgentRunLimits` rejects invalid budgets with `RangeError`. Omitted `maxModelCalls` / `maxToolCalls`
leave that budget uncapped. Checkpoints run before each model call and after natural stops or assistant errors;
the `assistant_error` checkpoint can request a retry with `{ retry: true }` up to `maxRecoveryAttempts`.

## Telemetry

`AgentTracer` is an optional observation port implemented by telemetry adapters; this package owns no exporter
lifecycle.

## License

MIT
