import { describe, expect, it, vi } from "vitest";
import {
	createNativeBridge,
	installNativeReceiver,
	type NativeHostGlobals,
	resolveNativeTransport,
} from "./native-bridge";
import type { PageToNative, RenderMessage } from "./protocol";

const renderMessage: RenderMessage = {
	type: "render",
	view: {
		id: "demo",
		version: "1.0.0",
		revision: "1.0.0",
		remoteName: "demo",
		expose: "./plugin",
		entry: "dist/mf-manifest.json",
		styles: [],
		locales: {},
		defaultLocale: "en",
		permissions: [],
	},
	toolCall: { toolCallId: "c1", toolName: "render_ui", args: {}, status: "success" },
	locale: "en",
	mode: "light",
};

function connect() {
	const sent: PageToNative[] = [];
	const rendered: RenderMessage[] = [];
	const onRender = (message: RenderMessage) => {
		rendered.push(message);
	};
	const bridge = createNativeBridge({ transport: (message) => sent.push(message), onRender });
	return { bridge, sent, rendered };
}

describe("resolveNativeTransport", () => {
	it("hands iOS the message object", () => {
		const posted: unknown[] = [];
		const postMessage = (message: unknown) => {
			posted.push(message);
		};
		const host: NativeHostGlobals = { webkit: { messageHandlers: { vettaHost: { postMessage } } } };

		resolveNativeTransport(host)({ type: "ready" });

		expect(posted).toEqual([{ type: "ready" }]);
	});

	it("hands Android a JSON string, because its interface only takes strings", () => {
		const posted: unknown[] = [];
		const postMessage = (message: unknown) => {
			posted.push(message);
		};
		const host: NativeHostGlobals = { VettaHostAndroid: { postMessage } };

		resolveNativeTransport(host)({ type: "size", height: 321 });

		expect(posted).toEqual(['{"type":"size","height":321}']);
	});

	it("finds a bridge the native shell injected after the page script ran", () => {
		const host: NativeHostGlobals = {};
		const send = resolveNativeTransport(host);
		const posted: unknown[] = [];
		const postMessage = (message: unknown) => {
			posted.push(message);
		};
		host.VettaHostAndroid = { postMessage };

		send({ type: "ready" });

		expect(posted).toHaveLength(1);
	});

	it("drops messages without throwing when it is opened in a plain browser", () => {
		const warnings: unknown[][] = [];
		const warn = vi.spyOn(console, "warn").mockImplementation((...args) => {
			warnings.push(args);
		});

		expect(() => resolveNativeTransport({})({ type: "ready" })).not.toThrow();

		expect(warnings.length).toBeGreaterThan(0);
		warn.mockRestore();
	});
});

describe("native bridge requests", () => {
	it("sends a plugin call and resolves with the value of the reply that carries its id", async () => {
		const { bridge, sent } = connect();

		const result = bridge.call("demo", "storage.readFile", ["a.json", "utf8"]);
		const call = sent[0];
		expect(call).toMatchObject({
			type: "call",
			pluginId: "demo",
			method: "storage.readFile",
			args: ["a.json", "utf8"],
		});
		bridge.receive({ type: "reply", id: (call as { id: string }).id, ok: true, value: "file text" });

		await expect(result).resolves.toBe("file text");
	});

	it("rejects with the native error message when the reply is a failure", async () => {
		const { bridge, sent } = connect();

		const result = bridge.call("demo", "storage.writeFile", ["a", "b", "utf8"]);
		bridge.receive({
			type: "reply",
			id: (sent[0] as { id: string }).id,
			ok: false,
			error: { message: "permission denied" },
		});

		await expect(result).rejects.toThrow("permission denied");
	});

	it("keeps concurrent requests apart by id, in whatever order the replies come back", async () => {
		const { bridge, sent } = connect();

		const first = bridge.call("demo", "storage.list", []);
		const prompt = bridge.sendPrompt("hello");
		const [firstCall, promptRequest] = sent as [{ id: string }, { id: string; type: string; text: string }];
		expect(promptRequest).toMatchObject({ type: "sendPrompt", text: "hello" });
		expect(promptRequest.id).not.toBe(firstCall.id);
		bridge.receive({ type: "reply", id: promptRequest.id, ok: true, value: { status: "sent" } });
		bridge.receive({ type: "reply", id: firstCall.id, ok: true, value: ["x"] });

		await expect(prompt).resolves.toEqual({ status: "sent" });
		await expect(first).resolves.toEqual(["x"]);
	});

	it("ignores a reply nobody is waiting for", () => {
		const { bridge } = connect();

		expect(() => bridge.receive({ type: "reply", id: "p999", ok: true, value: 1 })).not.toThrow();
	});

	it("rejects the request when the transport throws", async () => {
		const bridge = createNativeBridge({
			transport: () => {
				throw new Error("handler gone");
			},
			onRender: vi.fn(),
		});

		await expect(bridge.sendPrompt("hi")).rejects.toThrow("handler gone");
	});

	it("notifies without a variant key when the plugin gave none", () => {
		const { bridge, sent } = connect();

		bridge.notify("saved");
		bridge.notify("oops", "error");

		expect(sent).toEqual([
			{ type: "notify", message: "saved" },
			{ type: "notify", message: "oops", variant: "error" },
		]);
	});
});

describe("native bridge incoming messages", () => {
	it("passes render messages on, as an object or as JSON text", () => {
		const { bridge, rendered } = connect();

		bridge.receive(renderMessage);
		bridge.receive(JSON.stringify(renderMessage));

		expect(rendered).toEqual([renderMessage, renderMessage]);
	});

	it.each([
		["a non-object", 42],
		["broken JSON", "{nope"],
		["an unknown type", { type: "explode" }],
		["a render without a view", { ...renderMessage, view: undefined }],
		["a render with an unknown mode", { ...renderMessage, mode: "sepia" }],
	])("ignores %s instead of throwing", (_name, raw) => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const { bridge, rendered } = connect();

		expect(() => bridge.receive(raw)).not.toThrow();

		expect(rendered).toEqual([]);
		warn.mockRestore();
	});

	it("is reachable from native as window.__vettaHost.receive", () => {
		const { bridge, rendered } = connect();
		const host: NativeHostGlobals = {};

		installNativeReceiver(host, bridge);
		host.__vettaHost?.receive(renderMessage);

		expect(rendered).toEqual([renderMessage]);
	});
});
