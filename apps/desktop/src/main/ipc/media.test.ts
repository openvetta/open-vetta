import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	handlers: new Map<string, (...args: unknown[]) => unknown>(),
	received: [] as unknown[],
}));

vi.mock("electron", () => ({
	ipcMain: {
		handle: (channel: string, listener: (...args: unknown[]) => unknown) => mocks.handlers.set(channel, listener),
		removeHandler: (channel: string) => mocks.handlers.delete(channel),
	},
}));
vi.mock("../capabilities/media-providers.js", () => ({
	getDesktopMediaRuntime: () => ({
		// 原样回显收到的输入：断言的就是越过 IPC 边界后的内容。
		customImageProviders: {
			save: (input: unknown) => {
				mocks.received.push(input);
				return input;
			},
			fetchModels: (request: unknown) => {
				mocks.received.push(request);
				return request;
			},
		},
	}),
}));
vi.mock("./fs.js", () => ({ assertPathReadableForPreview: vi.fn() }));

import { registerMediaIpc } from "./media.js";

const invoke = (name: string, input: unknown): unknown =>
	mocks.handlers.get(`vetta:media:custom-image-providers:${name}`)?.({}, input);

describe("custom image provider IPC", () => {
	beforeEach(() => {
		mocks.received.length = 0;
		mocks.handlers.clear();
		registerMediaIpc();
	});

	it("passes every model with its own capabilities to the manager", () => {
		const models = [
			{ id: "a", supportsTextToImage: true, supportsImageToImage: false },
			{ id: "b", supportsTextToImage: false, supportsImageToImage: true },
		];
		expect(invoke("save", { name: "n", baseUrl: "https://x/v1", models, apiKey: "k", extra: 1 })).toEqual({
			name: "n",
			baseUrl: "https://x/v1",
			models,
			apiKey: "k",
		});
	});

	it("rejects malformed input before it reaches the manager", () => {
		expect(() => invoke("save", { name: "n", baseUrl: "https://x/v1", model: "a" })).toThrow(/Invalid/);
		expect(() => invoke("save", { name: "n", baseUrl: "https://x/v1", models: [{ id: 1 }] })).toThrow(/Invalid/);
		expect(() => invoke("fetch-models", { apiKey: "k" })).toThrow(/Invalid/);
		expect(mocks.received).toEqual([]);
	});

	it("forwards a model list request", () => {
		expect(invoke("fetch-models", { id: "c1", baseUrl: "https://x/v1", extra: 1 })).toEqual({
			id: "c1",
			baseUrl: "https://x/v1",
		});
	});
});
