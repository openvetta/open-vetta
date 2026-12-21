import { i18n, initI18n, loadLocaleBundle } from "@shared/i18n";
import type { CodingAgentSandboxAuthorizationFunctionRequest } from "@vetta/coding-agent/function-extensions";
import { beforeAll, describe, expect, it } from "vitest";
import { formatSandboxGrantPrompt } from "./sandbox-grant-prompt";

const WRITE_REQUEST: CodingAgentSandboxAuthorizationFunctionRequest = {
	requestId: "request-1",
	sessionId: "parent-session",
	title: "沙箱权限请求",
	message: "工具：write\n目标：../outside.txt",
	toolName: "write",
	capability: "file.write",
	target: "../outside.txt",
	resolvedTarget: "/outside.txt",
	sensitive: false,
};

beforeAll(async () => {
	await Promise.all([loadLocaleBundle("en"), loadLocaleBundle("zh")]);
	initI18n();
});

describe("sandbox grant prompt", () => {
	it("names the subagent that asked, in the UI language", () => {
		const fromSubagent = {
			...WRITE_REQUEST,
			origin: { kind: "subagent" as const, sessionId: "child-session", taskName: "review auth" },
		};

		expect(formatSandboxGrantPrompt(fromSubagent, i18n.getFixedT("en", "chat")).message).toBe(
			"Requested by subagent “review auth”\n工具：write\n目标：../outside.txt",
		);
		expect(formatSandboxGrantPrompt(fromSubagent, i18n.getFixedT("zh", "chat")).message).toBe(
			"子代理「review auth」发起的申请\n工具：write\n目标：../outside.txt",
		);
	});

	it("shows the session's own request as the host wrote it", () => {
		expect(formatSandboxGrantPrompt(WRITE_REQUEST, i18n.getFixedT("en", "chat"))).toEqual({
			title: "沙箱权限请求",
			message: "工具：write\n目标：../outside.txt",
		});
	});
});
