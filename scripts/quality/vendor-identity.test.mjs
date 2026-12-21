import { describe, expect, it } from "vitest";
import { findVendorIdentityViolations } from "./check-vendor-identity.mjs";

describe("check-vendor-identity guard", () => {
	it.each([
		["claude-code-ua", 'const ua = "claude-cli/2.1.2";'],
		["claude-code-prompt", 'const p = "You are Claude Code, Anthropic official CLI";'],
		["claude-code-beta", 'const beta = "claude-code-20250219";'],
		["claude-code-app-header", 'const h = { "x-app": "cli" };'],
		["claude-code-tool-names", "const fn = toClaudeCodeName;"],
		["claude-code-client-id", 'const id = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";'],
		["vscode-copilot-client-id", 'const id = "Iv1.b507a08c87ecfe98";'],
		["vscode-copilot-headers", 'const ua = "GitHubCopilotChat/0.35.0";'],
		["codex-cli-client", 'const id = "app_EMoamEEZ73f0CkXaXp7hrann";'],
		["google-cli-client", 'const id = "681255809395-abc";'],
		["google-ide-impersonation", 'const ua = "google-cloud-sdk vscode_cloudshelleditor/0.1";'],
	])("flags %s in source files", (rule, line) => {
		const violations = findVendorIdentityViolations([
			{ path: "packages/ai/src/example.ts", text: `// ok\n${line}\n` },
		]);
		expect(violations).toEqual([{ path: "packages/ai/src/example.ts", line: 2, rule }]);
	});

	it("skips test files, markdown files, and the guard script itself", () => {
		const sample = 'const ua = "claude-cli/2.1.2";\nconst h = "GitHubCopilotChat/0.35.0";';
		expect(
			findVendorIdentityViolations([
				{ path: "packages/ai/test/x.test.ts", text: sample },
				{ path: "packages/ai/src/foo.test.ts", text: sample },
				{ path: "packages/ai/CHANGELOG.md", text: sample },
				{ path: "scripts/quality/check-vendor-identity.mjs", text: sample },
			]),
		).toEqual([]);
	});
});
