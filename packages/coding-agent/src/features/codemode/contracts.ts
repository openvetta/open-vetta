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
	/** The call's arguments as JSON, first 300 characters; a large write is not kept whole in the session. */
	readonly inputPreview: string;
	readonly status: CodemodeCallStatus;
	readonly durationMs: number;
	/** The result or error text, first 200 characters. */
	readonly summary: string;
	/** Length of the call's full result or error text before any cut: how much output stayed out of the model's context. */
	readonly resultChars: number;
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
