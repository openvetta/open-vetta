import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REMOTE_FILE_CHUNK_BYTES } from "@vetta/remote-control";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InstalledPlugin } from "../../preload/api-types/plugins.js";
import { RemotePluginViewsHost } from "./remote-plugin-views.js";

vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

let workdir: string;
let hostRoot: string;
let pluginRoot: string;
let plugins: InstalledPlugin[];
let devTokens: Map<string, string>;
let changeListeners: Set<() => void>;

function writePlugin(root: string, overrides: Record<string, unknown> = {}): void {
	mkdirSync(join(root, "dist"), { recursive: true });
	mkdirSync(join(root, "locales"), { recursive: true });
	writeFileSync(
		join(root, "plugin.json"),
		JSON.stringify({
			id: "vetta-generative-ui",
			name: "Generative UI",
			version: "1.2.0",
			pluginApiVersion: "1.0.0",
			entry: "dist/mf-manifest.json",
			moduleFederation: { remoteName: "vetta_generative_ui", expose: "./plugin" },
			styles: ["dist/style.css", "dist/missing.css"],
			permissions: ["storage.read", "storage.write"],
			...overrides,
		}),
	);
	writeFileSync(join(root, "dist/mf-manifest.json"), "{}");
	writeFileSync(join(root, "dist/style.css"), "body{}");
	writeFileSync(join(root, "locales/en.json"), "{}");
	writeFileSync(join(root, "locales/zh.json"), "{}");
	writeFileSync(join(root, "locales/notes.txt"), "x");
}

function installed(overrides: Partial<InstalledPlugin> = {}): InstalledPlugin {
	return {
		id: "vetta-generative-ui",
		name: "Generative UI",
		version: "1.2.0",
		activeVersion: "1.2.0",
		enabled: true,
		rootPath: pluginRoot,
		defaultLocale: "en",
		permissions: ["storage.read", "storage.write"],
		grantedPermissions: ["storage.read"],
		...overrides,
	} as InstalledPlugin;
}

function callRecorder() {
	const received: unknown[] = [];
	return {
		received,
		call: async (payload: unknown) => {
			received.push(payload);
			return { result: null };
		},
	};
}

function host(calls = callRecorder(), debounceMs = 5) {
	const instance = new RemotePluginViewsHost({
		listPlugins: () => plugins,
		devReloadToken: (id) => devTokens.get(id),
		hostRoot,
		onPluginsChanged: (listener) => {
			changeListeners.add(listener);
			return () => changeListeners.delete(listener);
		},
		calls,
		debounceMs,
	});
	return { instance, calls };
}

const slot = { toolName: "render_ui", pluginId: "vetta-generative-ui" };
const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

beforeEach(() => {
	workdir = mkdtempSync(join(tmpdir(), "vetta-plugin-views-"));
	hostRoot = join(workdir, "host");
	pluginRoot = join(workdir, "plugin");
	mkdirSync(hostRoot, { recursive: true });
	writeFileSync(join(hostRoot, "index.html"), "<html>host</html>");
	writePlugin(pluginRoot);
	plugins = [installed()];
	devTokens = new Map();
	changeListeners = new Set();
});

afterEach(() => rmSync(workdir, { recursive: true, force: true }));

describe("plugin.views", () => {
	it("joins the renderer's slots with the installed manifest and fingerprints the host page", async () => {
		const { instance } = host();
		instance.setSlots([slot]);
		const snapshot = await instance.snapshot();
		expect(snapshot.hostVersion).toBe(createHash("sha256").update("<html>host</html>").digest("hex").slice(0, 16));
		expect(snapshot.views).toEqual([
			{
				toolName: "render_ui",
				plugin: {
					id: "vetta-generative-ui",
					version: "1.2.0",
					revision: "1.2.0",
					remoteName: "vetta_generative_ui",
					expose: "./plugin",
					entry: "dist/mf-manifest.json",
					styles: ["dist/style.css"],
					locales: { en: "locales/en.json", zh: "locales/zh.json" },
					defaultLocale: "en",
					permissions: ["storage.read"],
				},
			},
		]);
	});

	it("keys a dev-linked plugin's revision by its reload token so a rebuild refetches the files", async () => {
		devTokens.set("vetta-generative-ui", "1700");
		const { instance } = host();
		instance.setSlots([slot]);
		expect((await instance.snapshot()).views[0]?.plugin.revision).toBe("1.2.0-dev.1700");
	});

	it("leaves out slots whose plugin is gone, disabled or ships no loadable entry, and keeps the first of a repeated tool", async () => {
		const other = join(workdir, "other");
		writePlugin(other, { id: "other-plugin" });
		plugins = [
			installed({ enabled: false }),
			installed({ id: "other-plugin", rootPath: other }),
			installed({ id: "no-code", rootPath: join(workdir, "missing") }),
		];
		const { instance } = host();
		instance.setSlots([
			slot,
			{ toolName: "other_tool", pluginId: "other-plugin" },
			{ toolName: "other_tool", pluginId: "vetta-generative-ui" },
			{ toolName: "ghost", pluginId: "no-code" },
			{ toolName: "gone", pluginId: "uninstalled" },
		]);
		expect((await instance.snapshot()).views.map((view) => view.toolName)).toEqual(["other_tool"]);
	});

	it("lists no views when the host page was never built, so phones show the plain tool card", async () => {
		rmSync(hostRoot, { recursive: true });
		const { instance } = host();
		instance.setSlots([slot]);
		const snapshot = await instance.snapshot();
		expect(snapshot.hostVersion).toBe("unavailable");
		expect(snapshot.views).toEqual([]);
		await expect(instance.asset({ revision: "unavailable", path: "index.html" })).rejects.toMatchObject({
			code: "not_found",
		});
	});

	it("changes the fingerprint when the host page changes", async () => {
		const { instance } = host();
		const before = (await instance.snapshot()).hostVersion;
		writeFileSync(join(hostRoot, "index.html"), "<html>host v2 with more bytes</html>");
		expect((await instance.snapshot()).hostVersion).not.toBe(before);
	});
});

describe("plugin.views change events", () => {
	it("watches the catalog only while someone listens", () => {
		const { instance } = host();
		expect(changeListeners.size).toBe(0);
		const stop = instance.onChanged(() => undefined);
		expect(changeListeners.size).toBe(1);
		stop();
		expect(changeListeners.size).toBe(0);
	});

	it("tells listeners once when the slot list changes, not when it is pushed again unchanged", async () => {
		const { instance } = host();
		let changed = 0;
		instance.onChanged(() => {
			changed += 1;
		});
		instance.setSlots([slot]);
		instance.setSlots([slot]);
		await settle();
		expect(changed).toBe(1);
		instance.setSlots([slot]);
		await settle();
		expect(changed).toBe(1);
	});

	it("tells listeners when an upgrade or hot reload changes a view's revision under an unchanged slot list", async () => {
		const { instance } = host();
		instance.setSlots([slot]);
		let changed = 0;
		instance.onChanged(() => {
			changed += 1;
		});

		for (const listener of changeListeners) listener();
		await settle();
		expect(changed).toBe(0);

		devTokens.set("vetta-generative-ui", "1701");
		for (const listener of changeListeners) listener();
		await settle();
		expect(changed).toBe(1);
	});

	it("does nothing for slot changes while nobody listens", async () => {
		const { instance } = host();
		instance.setSlots([slot]);
		await settle();
		let changed = 0;
		instance.onChanged(() => {
			changed += 1;
		});
		await settle();
		expect(changed).toBe(0);
	});
});

describe("plugin.asset", () => {
	async function hostVersion(instance: RemotePluginViewsHost): Promise<string> {
		return (await instance.snapshot()).hostVersion;
	}

	it("reads host page files at the host fingerprint and plugin files at the bundle revision", async () => {
		const { instance } = host();
		instance.setSlots([slot]);
		const revision = await hostVersion(instance);
		const page = await instance.asset({ revision, path: "index.html" });
		expect(Buffer.from(page.data, "base64").toString()).toBe("<html>host</html>");
		expect(page).toMatchObject({ offset: 0, size: 17, mimeType: "text/html" });

		const entry = await instance.asset({
			pluginId: "vetta-generative-ui",
			revision: "1.2.0",
			path: "dist/style.css",
		});
		expect(entry).toMatchObject({ size: 6, mimeType: "text/css" });
		writeFileSync(join(pluginRoot, "dist/app.js"), "export {}");
		expect(
			await instance.asset({ pluginId: "vetta-generative-ui", revision: "1.2.0", path: "dist/app.js" }),
		).toMatchObject({ mimeType: "text/javascript" });
	});

	it("serves a large file in chunks that add up to the file", async () => {
		const bytes = Buffer.alloc(REMOTE_FILE_CHUNK_BYTES * 2 + 123, 7);
		writeFileSync(join(pluginRoot, "dist/big.bin"), bytes);
		const { instance } = host();
		instance.setSlots([slot]);
		const parts: Buffer[] = [];
		let offset = 0;
		for (;;) {
			const chunk = await instance.asset({
				pluginId: "vetta-generative-ui",
				revision: "1.2.0",
				path: "dist/big.bin",
				offset,
			});
			expect(chunk.size).toBe(bytes.byteLength);
			const part = Buffer.from(chunk.data, "base64");
			expect(part.byteLength).toBeLessThanOrEqual(REMOTE_FILE_CHUNK_BYTES);
			parts.push(part);
			offset += part.byteLength;
			if (offset >= chunk.size) break;
		}
		expect(Buffer.concat(parts).equals(bytes)).toBe(true);
		await expect(
			instance.asset({
				pluginId: "vetta-generative-ui",
				revision: "1.2.0",
				path: "dist/big.bin",
				offset: bytes.byteLength + 1,
			}),
		).rejects.toMatchObject({ code: "invalid_frame" });
	});

	it("honours the phone's chunk length and caps it at the default", async () => {
		const bytes = Buffer.alloc(REMOTE_FILE_CHUNK_BYTES * 2, 9);
		writeFileSync(join(pluginRoot, "dist/big.bin"), bytes);
		const { instance } = host();
		instance.setSlots([slot]);
		const base = { pluginId: "vetta-generative-ui", revision: "1.2.0", path: "dist/big.bin" };
		const small = await instance.asset({ ...base, offset: 10, length: 128 * 1024 });
		expect(Buffer.from(small.data, "base64").byteLength).toBe(128 * 1024);
		expect(small.offset).toBe(10);
		const capped = await instance.asset({ ...base, length: REMOTE_FILE_CHUNK_BYTES * 10 });
		expect(Buffer.from(capped.data, "base64").byteLength).toBe(REMOTE_FILE_CHUNK_BYTES);
	});

	it("answers file_changed for a stale revision so the phone asks for the views again", async () => {
		const { instance } = host();
		instance.setSlots([slot]);
		await expect(
			instance.asset({ pluginId: "vetta-generative-ui", revision: "1.1.0", path: "dist/style.css" }),
		).rejects.toMatchObject({ code: "file_changed", retryable: true });
		await expect(instance.asset({ revision: "old-host", path: "index.html" })).rejects.toMatchObject({
			code: "file_changed",
		});
	});

	it("answers not_found for paths that leave the root, however they are spelled", async () => {
		writeFileSync(join(workdir, "secret.txt"), "secret");
		symlinkSync(join(workdir, "secret.txt"), join(pluginRoot, "dist/link.txt"));
		symlinkSync(workdir, join(pluginRoot, "dist/up"));
		const { instance } = host();
		instance.setSlots([slot]);
		const read = (path: string) => instance.asset({ pluginId: "vetta-generative-ui", revision: "1.2.0", path });
		for (const path of [
			"../secret.txt",
			"dist/../../secret.txt",
			"..\\secret.txt",
			join(workdir, "secret.txt"),
			"C:\\secret.txt",
			"dist/link.txt",
			"dist/up/secret.txt",
			"dist",
			"dist/nothing.js",
			"dist/\0.js",
		]) {
			await expect(read(path)).rejects.toMatchObject({ code: "not_found" });
		}
		const revision = await hostVersion(instance);
		await expect(instance.asset({ revision, path: "../plugin/plugin.json" })).rejects.toMatchObject({
			code: "not_found",
		});
	});

	it("serves only what the view loads, not the rest of a dev-linked project", async () => {
		mkdirSync(join(pluginRoot, "src"));
		mkdirSync(join(pluginRoot, ".git"));
		mkdirSync(join(pluginRoot, "dist/nested"));
		mkdirSync(join(pluginRoot, "theme"));
		writeFileSync(join(pluginRoot, ".env"), "TOKEN=1");
		writeFileSync(join(pluginRoot, ".git/config"), "[core]");
		writeFileSync(join(pluginRoot, "src/index.ts"), "export {}");
		writeFileSync(join(pluginRoot, "dist/nested/chunk.js"), "export {}");
		writeFileSync(join(pluginRoot, "theme/extra.css"), "a{}");
		symlinkSync(join(pluginRoot, ".env"), join(pluginRoot, "dist/env-link"));
		writePlugin(pluginRoot, { styles: ["dist/style.css", "theme/extra.css"] });
		const { instance } = host();
		instance.setSlots([slot]);
		const read = (path: string) => instance.asset({ pluginId: "vetta-generative-ui", revision: "1.2.0", path });

		for (const path of [
			"dist/mf-manifest.json",
			"dist/nested/chunk.js",
			"./dist/style.css",
			"theme/extra.css",
			"locales/en.json",
			"locales/zh.json",
		]) {
			await expect(read(path)).resolves.toMatchObject({ offset: 0 });
		}
		for (const path of [
			".env",
			".git/config",
			"plugin.json",
			"src/index.ts",
			"locales/notes.txt",
			"dist/env-link",
			"dist/../.env",
			"theme/other.css",
		]) {
			await expect(read(path)).rejects.toMatchObject({ code: "not_found" });
		}
	});

	it("serves a plugin whose entry sits in the root only its declared files", async () => {
		writePlugin(pluginRoot, { entry: "mf-manifest.json" });
		writeFileSync(join(pluginRoot, "mf-manifest.json"), "{}");
		writeFileSync(join(pluginRoot, ".env"), "TOKEN=1");
		const { instance } = host();
		instance.setSlots([slot]);
		const read = (path: string) => instance.asset({ pluginId: "vetta-generative-ui", revision: "1.2.0", path });
		await expect(read("mf-manifest.json")).resolves.toMatchObject({ offset: 0 });
		await expect(read("dist/style.css")).resolves.toMatchObject({ offset: 0 });
		await expect(read(".env")).rejects.toMatchObject({ code: "not_found" });
		await expect(read("dist/mf-manifest.json")).rejects.toMatchObject({ code: "not_found" });
	});

	it("only serves plugins that currently have a view, and rejects malformed requests", async () => {
		const { instance } = host();
		await expect(
			instance.asset({ pluginId: "vetta-generative-ui", revision: "1.2.0", path: "plugin.json" }),
		).rejects.toMatchObject({ code: "not_found" });
		for (const payload of [
			undefined,
			{},
			{ revision: "x" },
			{ revision: "x", path: "a", offset: -1 },
			{ revision: "x", path: "a", length: 0 },
			{ revision: "x", path: "a", length: -5 },
			{ revision: "x", path: "a", length: 1.5 },
			{ revision: "x", path: "a", length: "4" },
			{ revision: "x", path: "a", pluginId: 3 },
		]) {
			await expect(instance.asset(payload)).rejects.toMatchObject({ code: "invalid_frame" });
		}
	});
});

describe("plugin.call", () => {
	it("passes the phone's payload to the call bridge", async () => {
		const { instance, calls } = host();
		instance.setSlots([slot]);
		const payload = { pluginId: "vetta-generative-ui", method: "storage.list", args: [] };
		await instance.call(payload);
		expect(calls.received).toEqual([payload]);
	});

	it("refuses a plugin that has no view in the current list, without bothering the renderer", async () => {
		const { instance, calls } = host();
		const call = (pluginId: string) => instance.call({ pluginId, method: "storage.list", args: [] });
		// No slot yet, then a slot for another plugin, then a disabled owner.
		await expect(call("vetta-generative-ui")).rejects.toMatchObject({ code: "not_found" });
		instance.setSlots([{ toolName: "other_tool", pluginId: "other-plugin" }]);
		await expect(call("vetta-generative-ui")).rejects.toMatchObject({ code: "not_found" });
		instance.setSlots([slot]);
		plugins = [installed({ enabled: false })];
		await expect(call("vetta-generative-ui")).rejects.toMatchObject({ code: "not_found" });
		expect(calls.received).toEqual([]);

		plugins = [installed()];
		await expect(call("vetta-generative-ui")).resolves.toEqual({ result: null });
		expect(calls.received).toHaveLength(1);
	});

	it("leaves a payload without a plugin id to the bridge's own validation", async () => {
		const { instance, calls } = host();
		await instance.call({ method: "storage.list", args: [] });
		expect(calls.received).toHaveLength(1);
	});
});
