export const CODEMODE_TOOL_NAME = "codemode";

/** Where the host keeps the sandbox worker and the QuickJS wasm when coding-agent is bundled. */
export interface CodemodeSandboxAssets {
	readonly workerUrl: string | URL;
	readonly wasmPath: string;
}

export type CodemodeCallStatus = "ok" | "error";

/** One nested tool call made by a script. */
export interface CodemodeCallRecord {
	readonly toolName: string;
	readonly input: unknown;
	readonly status: CodemodeCallStatus;
	readonly durationMs: number;
	/** The result or error text, first 200 characters. */
	readonly summary: string;
}

export interface CodemodeToolDetails {
	readonly kind: "codemode";
	readonly calls: readonly CodemodeCallRecord[];
	readonly durationMs: number;
	readonly error?: {
		readonly kind: "script" | "timeout" | "aborted" | "sandbox";
		readonly message: string;
	};
}
