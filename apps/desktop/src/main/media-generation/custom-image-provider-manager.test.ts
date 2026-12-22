import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MediaSubmitInput } from "@vetta-org/capability-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CredentialCryptography, CredentialVault } from "../credentials/credential-vault.js";
import { JobManager } from "../jobs/job-manager.js";
import { CustomImageProviderManager } from "./custom-image-provider-manager.js";
import { MediaArtifactStore } from "./media-artifact-store.js";
import { MediaProviderRegistry } from "./media-provider-registry.js";

vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

const API_KEY = "sk-test-secret-key-123456";
const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
const ownerId = "image-gen";
const signal = new AbortController().signal;

class TestCryptography implements CredentialCryptography {
	readonly backend = "test";
	isAvailable(): boolean {
		return true;
	}
	encrypt(plainText: string): string {
		return Buffer.from(plainText, "utf8").reverse().toString("base64");
	}
	decrypt(cipherText: string): string {
		return Buffer.from(cipherText, "base64").reverse().toString("utf8");
	}
}

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function readAllFiles(directory: string): string {
	return readdirSync(directory, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"))
		.join("\n");
}

describe("CustomImageProviderManager", () => {
	let directory: string;
	let artifacts: MediaArtifactStore;
	let registry: MediaProviderRegistry;
	let fetchMock: ReturnType<typeof vi.fn>;
	let vaultDirectory: string;

	function createManager(): CustomImageProviderManager {
		return new CustomImageProviderManager(registry, artifacts, {
			storePath: join(directory, "custom-image-providers.json"),
			vault: new CredentialVault(vaultDirectory, new TestCryptography()),
			fetch: fetchMock as unknown as (url: string, init: RequestInit) => Promise<Response>,
		});
	}

	beforeEach(() => {
		directory = mkdtempSync(join(tmpdir(), "vetta-custom-image-"));
		vaultDirectory = join(directory, "credentials");
		artifacts = new MediaArtifactStore();
		registry = new MediaProviderRegistry(new JobManager());
		fetchMock = vi.fn();
	});

	afterEach(() => {
		artifacts.dispose();
		rmSync(directory, { recursive: true, force: true });
	});

	const input = {
		name: "My Images",
		baseUrl: "https://img.example.com/v1/",
		models: [{ id: "gpt-image-1", supportsTextToImage: true, supportsImageToImage: true }],
		apiKey: API_KEY,
	};

	it("publishes saved services to the provider list with per-mode models", () => {
		const manager = createManager();
		const saved = manager.save(input);

		const providers = registry.listProviders();
		expect(providers).toHaveLength(1);
		expect(providers[0]).toMatchObject({ id: `custom-openai:${saved.id}`, displayName: "My Images" });
		const capability = providers[0]?.capabilities[0];
		expect(capability).toMatchObject({
			operation: "generate",
			kind: "image",
			modes: ["text-to-image", "image-to-image"],
			defaultModelId: "gpt-image-1",
			models: [{ id: "gpt-image-1", sourceDisplayName: "My Images", modes: ["text-to-image", "image-to-image"] }],
		});
		expect(JSON.stringify(providers)).not.toContain(API_KEY);
	});

	it("only offers the modes the user marked", () => {
		createManager().save({
			...input,
			models: [{ id: "gpt-image-1", supportsTextToImage: true, supportsImageToImage: false }],
		});
		expect(registry.listProviders()[0]?.capabilities[0]).toMatchObject({ modes: ["text-to-image"] });
	});

	it("keeps the API key in the vault only — never in the store file, list result or logs of saved state", () => {
		const manager = createManager();
		manager.save(input);

		expect(readFileSync(join(directory, "custom-image-providers.json"), "utf8")).not.toContain(API_KEY);
		expect(readAllFiles(vaultDirectory)).not.toContain(API_KEY);
		expect(JSON.stringify(manager.list())).not.toContain(API_KEY);
		expect(manager.list()[0]).toMatchObject({ name: "My Images", hasApiKey: true });
	});

	it("restores services (and their keys) after a restart", async () => {
		createManager().save(input);
		const secondRegistry = new MediaProviderRegistry(new JobManager());
		registry = secondRegistry;
		fetchMock.mockResolvedValue(jsonResponse({ data: [{ b64_json: PNG_BASE64 }] }));
		const restored = createManager();

		expect(secondRegistry.listProviders()).toHaveLength(1);
		const job = await secondRegistry.submit(
			{
				operation: "generate",
				ownerId,
				providerId: secondRegistry.listProviders()[0]!.id,
				kind: "image",
				mode: "text-to-image",
				prompt: "a cat",
				inputs: [],
			},
			signal,
		);
		expect(job.status).toBe("succeeded");
		expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({
			Authorization: `Bearer ${API_KEY}`,
		});
		restored.dispose();
	});

	it("sends text-to-image to {baseUrl}/images/generations with model, prompt, size and bearer auth", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ data: [{ b64_json: PNG_BASE64 }] }));
		const saved = createManager().save(input);

		const job = await registry.submit(
			{
				operation: "generate",
				ownerId,
				providerId: `custom-openai:${saved.id}`,
				kind: "image",
				mode: "text-to-image",
				prompt: "a red fox",
				dimensions: { width: 1024, height: 1536 },
				inputs: [],
			},
			signal,
		);

		expect(job.status).toBe("succeeded");
		expect(job.artifacts[0]).toMatchObject({ kind: "image", mimeType: "image/png" });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("https://img.example.com/v1/images/generations");
		expect(init.method).toBe("POST");
		expect(init.headers).toMatchObject({ Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" });
		expect(JSON.parse(init.body as string)).toEqual({
			model: "gpt-image-1",
			prompt: "a red fox",
			n: 1,
			size: "1024x1536",
		});
	});

	it("sends image-to-image as multipart to {baseUrl}/images/edits", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ data: [{ b64_json: PNG_BASE64 }] }));
		const saved = createManager().save(input);
		vi.spyOn(artifacts, "resolveInput").mockResolvedValue({ data: Buffer.from("png-bytes"), mimeType: "image/png" });

		const job = await registry.submit(
			{
				operation: "generate",
				ownerId,
				providerId: `custom-openai:${saved.id}`,
				kind: "image",
				mode: "image-to-image",
				prompt: "make it blue",
				inputs: [{ kind: "image", source: { type: "workspace-file", path: "/tmp/in.png" } }],
			},
			signal,
		);

		expect(job.status).toBe("succeeded");
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("https://img.example.com/v1/images/edits");
		expect(init.headers).toEqual({ Authorization: `Bearer ${API_KEY}` });
		const form = init.body as FormData;
		expect(form.get("model")).toBe("gpt-image-1");
		expect(form.get("prompt")).toBe("make it blue");
		expect(form.get("image")).toBeInstanceOf(Blob);
	});

	it("downloads url results and only sends auth to the same origin", async () => {
		fetchMock
			.mockResolvedValueOnce(jsonResponse({ data: [{ url: "https://cdn.other.example/out.png" }] }))
			.mockResolvedValueOnce(
				new Response(Buffer.from(PNG_BASE64, "base64"), { headers: { "content-type": "image/png" } }),
			);
		const saved = createManager().save(input);

		const job = await registry.submit(
			{
				operation: "generate",
				ownerId,
				providerId: `custom-openai:${saved.id}`,
				kind: "image",
				mode: "text-to-image",
				prompt: "x",
				inputs: [],
			},
			signal,
		);

		expect(job.status).toBe("succeeded");
		const [downloadUrl, downloadInit] = fetchMock.mock.calls[1] as [string, RequestInit];
		expect(downloadUrl).toBe("https://cdn.other.example/out.png");
		expect(JSON.stringify(downloadInit.headers)).not.toContain(API_KEY);
	});

	it("redacts the key if the upstream error echoes it", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ error: { message: `bad key ${API_KEY}` } }, 401));
		const saved = createManager().save(input);

		const job = await registry.submit(
			{
				operation: "generate",
				ownerId,
				providerId: `custom-openai:${saved.id}`,
				kind: "image",
				mode: "text-to-image",
				prompt: "x",
				inputs: [],
			},
			signal,
		);

		expect(job.status).toBe("failed");
		expect(job.error?.code).toBe("unauthenticated");
		expect(job.error?.message).toContain("***");
		expect(JSON.stringify(job)).not.toContain(API_KEY);
	});

	it("keeps the stored key on edit when left blank, but demands a new one if the host changes", () => {
		const manager = createManager();
		const saved = manager.save(input);

		const renamed = manager.save({ ...input, id: saved.id, name: "Renamed", apiKey: undefined });
		expect(renamed.hasApiKey).toBe(true);
		expect(registry.listProviders()[0]?.displayName).toBe("Renamed");

		expect(() =>
			manager.save({ ...input, id: saved.id, baseUrl: "https://evil.example.com/v1", apiKey: undefined }),
		).toThrow(/API key is required/);
	});

	it("removes the provider, its record and its key", () => {
		const manager = createManager();
		const saved = manager.save(input);

		manager.remove(saved.id);

		expect(registry.listProviders()).toEqual([]);
		expect(manager.list()).toEqual([]);
		expect(readAllFiles(vaultDirectory)).toBe("");
	});

	it("rejects invalid configuration", () => {
		const manager = createManager();
		expect(() => manager.save({ ...input, baseUrl: "ftp://x" })).toThrow(/http/);
		expect(() => manager.save({ ...input, baseUrl: "https://user:pass@x.example/v1" })).toThrow(/credentials/);
		const model = { id: "m", supportsTextToImage: true, supportsImageToImage: false };
		expect(() => manager.save({ ...input, models: [{ ...model, supportsTextToImage: false }] })).toThrow(
			/at least one of text-to-image or image-to-image for m/i,
		);
		expect(() => manager.save({ ...input, models: [] })).toThrow(/At least one model/);
		expect(() => manager.save({ ...input, models: [model, { ...model, id: " m " }] })).toThrow(/listed twice: m/);
		expect(() => manager.save({ ...input, apiKey: "" })).toThrow(/API key/);
		expect(() => manager.save({ ...input, models: [{ ...model, id: " " }] })).toThrow(/Model/);
		expect(registry.listProviders()).toEqual([]);
	});

	it("offers several models under one service, each with its own modes", async () => {
		fetchMock.mockImplementation(async () => jsonResponse({ data: [{ b64_json: PNG_BASE64 }] }));
		const saved = createManager().save({
			...input,
			models: [
				{ id: "draw-only", supportsTextToImage: true, supportsImageToImage: false },
				{ id: "edit-only", supportsTextToImage: false, supportsImageToImage: true },
			],
		});
		vi.spyOn(artifacts, "resolveInput").mockResolvedValue({ data: Buffer.from("png-bytes"), mimeType: "image/png" });
		expect(registry.listProviders()).toHaveLength(1);
		expect(registry.listProviders()[0]?.capabilities[0]).toMatchObject({
			modes: ["text-to-image", "image-to-image"],
			models: [
				{ id: "draw-only", modes: ["text-to-image"] },
				{ id: "edit-only", modes: ["image-to-image"] },
			],
		});

		const edit: MediaSubmitInput = {
			operation: "generate",
			ownerId,
			providerId: `custom-openai:${saved.id}`,
			kind: "image",
			mode: "image-to-image",
			prompt: "x",
			inputs: [{ kind: "image", source: { type: "workspace-file", path: "/tmp/in.png" } }],
		};
		// 不指定模型时选支持该模式的那个，而不是列表里的第一个。
		expect((await registry.submit(edit, signal)).status).toBe("succeeded");
		expect(((fetchMock.mock.calls[0]?.[1] as RequestInit).body as FormData).get("model")).toBe("edit-only");
		const rejected = await registry.submit({ ...edit, modelId: "draw-only" }, signal);
		expect(rejected.error?.code).toBe("invalid-request");
	});

	it("keeps single-model services written by earlier versions, with their id and key", async () => {
		const storePath = join(directory, "custom-image-providers.json");
		const saved = createManager().save(input);
		writeFileSync(
			storePath,
			JSON.stringify({
				schemaVersion: 1,
				providers: [
					{
						id: saved.id,
						name: "Old",
						baseUrl: "https://img.example.com/v1",
						model: "dall-e-3",
						supportsTextToImage: true,
						supportsImageToImage: false,
					},
				],
			}),
		);
		registry = new MediaProviderRegistry(new JobManager());
		const manager = createManager();

		const models = [{ id: "dall-e-3", supportsTextToImage: true, supportsImageToImage: false }];
		expect(manager.list()).toEqual([
			{ id: saved.id, name: "Old", baseUrl: "https://img.example.com/v1", models, hasApiKey: true },
		]);
		expect(registry.listProviders()[0]?.id).toBe(`custom-openai:${saved.id}`);

		const added = { id: "gpt-image-1", supportsTextToImage: true, supportsImageToImage: true };
		manager.save({ ...input, id: saved.id, models: [...models, added], apiKey: undefined });
		expect(JSON.parse(readFileSync(storePath, "utf8"))).toMatchObject({
			schemaVersion: 2,
			providers: [{ id: saved.id, models: [...models, added] }],
		});
	});

	describe("fetchModels", () => {
		const form = { baseUrl: "https://img.example.com/v1/", apiKey: API_KEY };

		it("asks {baseUrl}/models with the unsaved form values and returns the ids", async () => {
			fetchMock.mockResolvedValue(
				jsonResponse({ data: [{ id: "gpt-image-1", owned_by: "openai" }, { id: "dall-e-3" }] }),
			);

			await expect(createManager().fetchModels(form)).resolves.toEqual({
				ok: true,
				models: [{ id: "dall-e-3" }, { id: "gpt-image-1", ownedBy: "openai" }],
			});
			const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
			expect(url).toBe("https://img.example.com/v1/models");
			expect(init.headers).toEqual({ Authorization: `Bearer ${API_KEY}` });
		});

		it("uses the stored key when editing, but never sends it to a different host", async () => {
			fetchMock.mockResolvedValue(jsonResponse({ data: [{ id: "m" }] }));
			const manager = createManager();
			const { id } = manager.save(input);

			await expect(manager.fetchModels({ id, baseUrl: input.baseUrl })).resolves.toMatchObject({ ok: true });
			expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toEqual({ Authorization: `Bearer ${API_KEY}` });

			await expect(manager.fetchModels({ id, baseUrl: "https://evil.example.com/v1" })).resolves.toEqual({
				ok: false,
				reason: "api-key-required",
			});
			expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["https://img.example.com/v1/models"]);
		});

		it.each([
			[401, { reason: "unauthorized", status: 401 }],
			[404, { reason: "not-supported", status: 404 }],
			[500, { reason: "http", status: 500 }],
		])("explains HTTP %i", async (status, expected) => {
			fetchMock.mockResolvedValue(jsonResponse({}, status));
			await expect(createManager().fetchModels(form)).resolves.toEqual({ ok: false, ...expected });
		});

		it("tells apart a bad address, a non-JSON page, an empty list, a timeout and a network failure", async () => {
			const manager = createManager();
			await expect(manager.fetchModels({ ...form, baseUrl: "nope" })).resolves.toEqual({
				ok: false,
				reason: "invalid-base-url",
			});
			fetchMock.mockResolvedValueOnce(new Response("<html></html>"));
			await expect(manager.fetchModels(form)).resolves.toEqual({ ok: false, reason: "invalid-response" });
			fetchMock.mockResolvedValueOnce(jsonResponse({ data: [] }));
			await expect(manager.fetchModels(form)).resolves.toEqual({ ok: false, reason: "no-models" });
			fetchMock.mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"));
			await expect(manager.fetchModels(form)).resolves.toEqual({ ok: false, reason: "timeout" });
			fetchMock.mockRejectedValueOnce(new Error(`refused ${API_KEY}`));
			await expect(manager.fetchModels(form)).resolves.toEqual({
				ok: false,
				reason: "network",
				detail: "refused ***",
			});
		});
	});
});
