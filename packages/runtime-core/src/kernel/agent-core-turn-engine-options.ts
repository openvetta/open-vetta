import type { AgentLoopLimits, AgentTracer, AgentTracingOptions, StreamFn } from "@vetta/agent-core";
import type { Api, Model, SimpleStreamOptions } from "@vetta/ai";

export interface AgentCoreTurnEngineOptions {
	/** Compatibility fallback; production Runtime should bind the model per turn. */
	readonly model?: Model<Api>;
	readonly streamOptions?: Omit<SimpleStreamOptions, "sessionId" | "signal">;
	readonly streamFn?: StreamFn;
	readonly getApiKey?: (provider: string) => Promise<string | undefined> | string | undefined;
	/** Platform-neutral observation port owned and disposed by the host. */
	readonly tracer?: AgentTracer;
	/** Shared tracing policy; execute supplies the concrete session identity. */
	readonly tracing?: AgentTracingOptions;
	/** Optional model/tool-call caps and the checkpoint budget applied to every turn. */
	readonly limits?: AgentLoopLimits;
	/** Resolves credentials for the exact model bound to the current turn. */
	readonly resolveApiKey?: (model: Model<Api>) => Promise<string | undefined> | string | undefined;
}
