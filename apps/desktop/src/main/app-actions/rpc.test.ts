import { ActionRpcError } from "@vetta/action-rpc";
import { describe, expect, it, vi } from "vitest";
import { createActionRpcRuntime } from "./rpc.js";
import type { AppActionRuntime } from "./runtime.js";

vi.mock("../logger.js", () => ({ getAppLogger: () => ({ error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));

const context = { requestId: "r1", signal: new AbortController().signal };
const rpcWith = (result: unknown) => createActionRpcRuntime({ run: async () => result } as unknown as AppActionRuntime);

describe("action RPC run", () => {
	it("用户在审批里点拒绝时，RPC 调用方收到 ACTION_REJECTED 错误而不是成功结果", async () => {
		const rpc = rpcWith({
			status: "rejected",
			actionId: "plugins.manage",
			actionTitle: "插件管理",
			message: "用户拒绝 action",
		});
		const error = await Promise.resolve()
			.then(() => rpc.run("plugins.manage", { operation: "install-from-path" }, context))
			.catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(ActionRpcError);
		expect(error).toMatchObject({
			code: "ACTION_REJECTED",
			message: "用户拒绝 action",
			details: { actionId: "plugins.manage" },
		});
	});

	it("其他结果原样返回，包括恰好带 status 字段的正常结果", async () => {
		const ok = { status: "installed", plugin: { id: "demo" } };
		expect(await rpcWith(ok).run("plugins.manage", {}, context)).toEqual(ok);
	});
});
