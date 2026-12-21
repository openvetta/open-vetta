import { ActionRpcError } from "@vetta/action-rpc";
import type { WebContents } from "electron";
import { describe, expect, it, vi } from "vitest";
import { ActionApprovalBroker } from "./approval-broker.js";
import { AppActionCatalog } from "./catalog.js";
import { createActionRpcRuntime } from "./rpc.js";
import { AppActionRuntime } from "./runtime.js";
import type { ActionDefinition, JsonValue } from "./types.js";

vi.mock("../logger.js", () => ({
	getAppLogger: () => ({
		debug: () => undefined,
		error: () => undefined,
		info: () => undefined,
		warn: () => undefined,
	}),
}));
vi.mock("../window-manager.js", () => ({
	showMainWindow: () => undefined,
	waitForMainWindowRendererReady: async () => undefined,
}));

interface Sent {
	readonly channel: string;
	readonly payload: { approvalId?: string };
}

function fakeWebContents(destroyed = false): { webContents: WebContents; sent: Sent[] } {
	const sent: Sent[] = [];
	const webContents = {
		isDestroyed: () => destroyed,
		on: () => undefined,
		removeListener: () => undefined,
		send: (channel: string, payload: Sent["payload"]) => sent.push({ channel, payload }),
	} as unknown as WebContents;
	return { webContents, sent };
}

/** 一个需要审批的写入动作：只有真正执行时才落到 written。 */
function writeAction(written: JsonValue[]): ActionDefinition {
	return {
		id: "swarm-skills.manage",
		domain: "swarm-skills",
		title: "Manage swarm skills",
		summary: "Create a swarm skill",
		availability: "gui-renderer",
		permission: "plugin.vetta-actions.app-action.write",
		inputSchema: { description: "Swarm skill" },
		examples: [],
		approval: {
			defaultPresentation: "swarm-skills.create",
			presentations: [{ id: "swarm-skills.create", title: "Create", description: "Show the file" }],
		},
		validateInput: (input) => input as JsonValue,
		requiresApproval: (_input, context) => context.source === "local-server",
		run: async (input) => {
			written.push(input);
			return { operation: "create" };
		},
	};
}

function rpcOver(broker: ActionApprovalBroker, written: JsonValue[]) {
	const catalog = new AppActionCatalog();
	catalog.register(writeAction(written), { providerId: "plugin:vetta-actions:test" });
	return createActionRpcRuntime(new AppActionRuntime(catalog, broker));
}

const context = { requestId: "r1", signal: new AbortController().signal };
const input = { operation: "create", name: "relay" };

async function failure(run: () => unknown): Promise<unknown> {
	return Promise.resolve()
		.then(run)
		.then(
			() => {
				throw new Error("expected the action to fail");
			},
			(error: unknown) => error,
		);
}

describe("action approval when nobody can approve", () => {
	it("fails without writing when the approval window is gone", async () => {
		const written: JsonValue[] = [];
		const { webContents } = fakeWebContents(true);

		const error = await failure(() =>
			rpcOver(new ActionApprovalBroker(webContents), written).run("swarm-skills.manage", input, context),
		);

		expect(error).toBeInstanceOf(ActionRpcError);
		expect(error).toMatchObject({ code: "ACTION_APPROVAL_UNAVAILABLE" });
		expect(written).toEqual([]);
	});

	it("fails without writing when nobody answers before the approval expires", async () => {
		const written: JsonValue[] = [];
		const { webContents, sent } = fakeWebContents();

		const error = await failure(() =>
			rpcOver(new ActionApprovalBroker(webContents, 20), written).run("swarm-skills.manage", input, context),
		);

		expect(error).toMatchObject({ code: "ACTION_APPROVAL_TIMEOUT" });
		expect(sent.map((message) => message.channel)).toEqual([
			"vetta:action-approval:request",
			"vetta:action-approval:timeout",
		]);
		expect(written).toEqual([]);
	});

	it("reports a rejection to the CLI as ACTION_REJECTED and writes nothing", async () => {
		const written: JsonValue[] = [];
		const { webContents, sent } = fakeWebContents();
		const broker = new ActionApprovalBroker(webContents);
		const pending = failure(() => rpcOver(broker, written).run("swarm-skills.manage", input, context));
		await vi.waitFor(() => expect(sent).toHaveLength(1));

		broker.respond(sent[0]?.payload.approvalId ?? "", false);

		expect(await pending).toMatchObject({ code: "ACTION_REJECTED" });
		expect(written).toEqual([]);
	});

	it("writes only after the user approves", async () => {
		const written: JsonValue[] = [];
		const { webContents, sent } = fakeWebContents();
		const broker = new ActionApprovalBroker(webContents);
		const pending = rpcOver(broker, written).run("swarm-skills.manage", input, context);
		await vi.waitFor(() => expect(sent).toHaveLength(1));
		expect(written).toEqual([]);

		broker.respond(sent[0]?.payload.approvalId ?? "", true);

		expect(await pending).toEqual({ operation: "create" });
		expect(written).toEqual([input]);
	});
});
