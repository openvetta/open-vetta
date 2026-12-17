import { afterEach, describe, expect, it, vi } from "vitest";
import { PLUGIN_REMOTE_VIEW_CHANNELS, type PluginRemoteCallRequest } from "../../shared/plugin-remote-views-ipc.js";
import { RemotePluginCallBridge } from "./remote-plugin-call.js";

afterEach(() => vi.useRealTimers());

function bridge(timeoutMs?: number) {
	const sent: PluginRemoteCallRequest[] = [];
	const instance = new RemotePluginCallBridge({
		send: (channel, request) => {
			expect(channel).toBe(PLUGIN_REMOTE_VIEW_CHANNELS.CALL_REQUEST);
			sent.push(request);
		},
		timeoutMs,
	});
	return { instance, sent };
}

const listCall = { pluginId: "vetta-generative-ui", method: "storage.list", args: ["drafts/"] };

describe("RemotePluginCallBridge", () => {
	it("forwards the call to the renderer and returns the value its context produced", async () => {
		const { instance, sent } = bridge();
		const pending = instance.call(listCall);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject(listCall);
		instance.respond(sent[0]?.requestId ?? "", { ok: true, value: ["drafts/a.json"] });
		await expect(pending).resolves.toEqual({ result: ["drafts/a.json"] });
	});

	it("tells the phone to retry while the plugin has no live activation", async () => {
		const { instance, sent } = bridge();
		const pending = instance.call(listCall);
		instance.respond(sent[0]?.requestId ?? "", { ok: false, code: "inactive", message: "not active" });
		await expect(pending).rejects.toMatchObject({ code: "busy", retryable: true });
	});

	it("brings a missing permission back as forbidden and other context errors as they are", async () => {
		const { instance, sent } = bridge();
		const denied = instance.call(listCall);
		instance.respond(sent[0]?.requestId ?? "", {
			ok: false,
			code: "failed",
			message: "Plugin permission denied: storage.read",
		});
		await expect(denied).rejects.toMatchObject({
			code: "forbidden",
			message: "Plugin permission denied: storage.read",
		});

		const broken = instance.call(listCall);
		instance.respond(sent[1]?.requestId ?? "", { ok: false, code: "failed", message: "disk full" });
		await expect(broken).rejects.toMatchObject({ code: "internal_error", message: "disk full" });
	});

	it("refuses methods the phone may not reach without bothering the renderer", async () => {
		const { instance, sent } = bridge();
		for (const method of ["secrets.get", "fs.readFile", "conversation.sendPrompt", undefined]) {
			await expect(instance.call({ ...listCall, method })).rejects.toMatchObject({ code: "invalid_frame" });
		}
		await expect(instance.call({ ...listCall, args: "x" })).rejects.toMatchObject({ code: "invalid_frame" });
		await expect(instance.call({ ...listCall, pluginId: "" })).rejects.toMatchObject({ code: "invalid_frame" });
		expect(sent).toEqual([]);
	});

	it("answers busy when the window is gone and times out a renderer that never answers", async () => {
		const gone = new RemotePluginCallBridge({
			send: () => {
				throw new Error("Object has been destroyed");
			},
		});
		await expect(gone.call(listCall)).rejects.toMatchObject({ code: "busy" });

		vi.useFakeTimers();
		const { instance } = bridge(1_000);
		const pending = instance.call(listCall);
		const settled = expect(pending).rejects.toMatchObject({ code: "request_timeout", retryable: true });
		await vi.advanceTimersByTimeAsync(1_000);
		await settled;
	});
});
