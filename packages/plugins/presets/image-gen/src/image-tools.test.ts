import type {
	PluginArtifactsApi,
	PluginAgentToolRegistration,
	PluginContext,
	PluginImageRef,
	PluginJob,
	PluginJobRef,
	PluginJobsApi,
	PluginJobWaitOptions,
	PluginMediaArtifact,
	PluginMediaApi,
	PluginMediaJob,
} from "@vetta-org/plugin-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImageRepository } from "./image-repository";
import { registerImageTools, selectImageProvider } from "./image-tools";
import { encodeImageModelSelection } from "./model-choice";

interface GenerateToolInput {
	prompt: string;
	size?: string;
	model?: string;
}

interface EditToolInput extends GenerateToolInput {
	sourceImageId?: string;
	sourceImagePath?: string;
}

function toolContext<TInput>(input: TInput) {
	return {
		session: { id: "session-1", cwd: "/work/project" },
		trigger: { input },
	} as unknown as Parameters<PluginAgentToolRegistration<TInput>["handler"]>[0];
}

describe("image generation media tools", () => {
	const registrations = new Map<string, PluginAgentToolRegistration<unknown>>();
	const listProviders = vi.fn<PluginMediaApi["listProviders"]>();
	const submit = vi.fn<PluginMediaApi["submit"]>();
	const wait = vi.fn<
		(job: PluginJob | PluginJobRef | string, options?: PluginJobWaitOptions) => Promise<PluginJob>
	>();
	const persistArtifact = vi.fn<PluginArtifactsApi["persist"]>();
	const releaseArtifact = vi.fn<PluginArtifactsApi["release"]>();
	const persist = vi.fn<ImageRepository["persist"]>();
	const read = vi.fn<ImageRepository["read"]>();
	const lineage = vi.fn<ImageRepository["lineage"]>();
	const sessionLineages = vi.fn<ImageRepository["sessionLineages"]>();
	// 宿主的活动面板按会话各自记着打开了哪张卡；不带 sessionId 时落在用户正在看的会话上。
	const activityPanels = new Map<string, { tabId: string; cwd?: string }>();
	const openActivityTab = (tabId: string, options?: { cwd?: string; sessionId?: string }) => {
		activityPanels.set(options?.sessionId ?? "displayed-session", { tabId, cwd: options?.cwd });
	};
	const getImageGeneration = vi.fn();
	const media: PluginMediaApi = {
		registerProvider: vi.fn(),
		listProviders,
		onProvidersChanged: vi.fn(),
		submit,
	};
	const jobs: PluginJobsApi = {
		get: vi.fn(),
		cancel: vi.fn(),
		wait: async <TJob extends PluginJob = PluginJob>(
			job: TJob | PluginJobRef | string,
			options?: PluginJobWaitOptions,
		): Promise<TJob> => (await wait(job, options)) as TJob,
	};
	const artifacts: PluginArtifactsApi = { persist: persistArtifact, release: releaseArtifact };
	const repository: ImageRepository = { persist, read, lineage, sessionLineages };
	const ctx = {
		media,
		jobs,
		artifacts,
		agent: {
			registerTool: (registration: PluginAgentToolRegistration<unknown>) => {
				registrations.set(registration.id, registration);
				return { dispose() {} };
			},
		},
		ui: { openActivityTab },
		official: { agent: { getImageGeneration } },
	} as unknown as PluginContext;

	beforeEach(() => {
		registrations.clear();
		activityPanels.clear();
		vi.clearAllMocks();
		getImageGeneration.mockResolvedValue({});
		listProviders.mockResolvedValue([
			{
				id: "desktop-app:vetta",
				ownerId: "desktop-app",
				protocolVersion: 2,
				capabilities: [
					{ operation: "generate", kind: "image", modes: ["text-to-image", "image-to-image"] },
				],
			},
		]);
		releaseArtifact.mockResolvedValue();
		registerImageTools(ctx, repository);
	});

	function tool<TInput>(id: string): PluginAgentToolRegistration<TInput> {
		const registration = registrations.get(id);
		if (!registration) throw new Error(`tool was not registered: ${id}`);
		return registration as PluginAgentToolRegistration<TInput>;
	}

	// 两个工具每次调用都产生外部计费且不可撤销，描述必须自带排除段。
	it.each(["generate-image", "edit-image"])(
		"%s describes when NOT to use the billed operation",
		(id) => {
			const description = tool(id).description ?? "";
			expect(description).toMatch(/\bDo NOT use\b/);
			expect(description).toContain("Every call is billed");
		},
	);

	it("registers explicit positive routing for generated visual deliverables", () => {
		const description = tool("generate-image").description ?? "";
		expect(description).toContain("actual visual deliverable");
		expect(description).toContain("brief requests in any language");
		expect(description).toContain("Use `edit_image` only when modifying an existing image");
	});

	// 注册合同不再携带工具副作用分级。
	it.each(["generate-image", "edit-image"])("%s registers without side-effect metadata", (id) => {
		expect(tool(id)).not.toHaveProperty("side_effect");
	});

	it("saves the generated artifact as a plugin blob and releases the temporary handle", async () => {
		const artifact = imageArtifact("artifact-1", "image/png", 128);
		const job = succeededJob("job-1", artifact);
		submit.mockResolvedValue(job);
		wait.mockResolvedValue(job);
		persistArtifact.mockResolvedValue({
			type: "plugin-blob",
			blobId: "blob-1",
			url: "vetta-media://local/blob-1",
			mimeType: "image/png",
			sizeBytes: 128,
		});
		const image: PluginImageRef = {
			id: "blob-1",
			rootId: "blob-1",
			url: "vetta-media://local/blob-1",
			mimeType: "image/png",
		};
		persist.mockResolvedValue(image);

		await expect(
			tool<GenerateToolInput>("generate-image").handler(toolContext({ prompt: "draw a fox", size: "1280x720" })),
		).resolves.toMatchObject({
			ok: true,
			images: [image],
			// 默认不重复贴图；对比、讲解时允许引用，且地址要在模型可见的文本里。
			summary: expect.stringMatching(/vetta-media:\/\/local\/blob-1.*by default do not embed.*compare versions/s),
		});
		expect(submit).toHaveBeenCalledWith({
			operation: "generate",
			providerId: "desktop-app:vetta",
			kind: "image",
			mode: "text-to-image",
			prompt: "draw a fox",
			dimensions: { width: 1280, height: 720 },
			inputs: [],
		});
		expect(wait).toHaveBeenCalledWith(job, { pollIntervalMs: 1_000 });
		expect(persistArtifact).toHaveBeenCalledWith(artifact, { type: "plugin-blob" });
		expect(releaseArtifact).toHaveBeenCalledWith(artifact);
		expect(persist).toHaveBeenCalledWith(
			{ id: "blob-1", url: "vetta-media://local/blob-1", mimeType: "image/png" },
			{ providerId: "desktop-app:vetta", sessionId: "session-1" },
		);
		// 带上触发会话，后台会话生成完不会在用户正在看的会话里打开面板。
		expect(activityPanels).toEqual(new Map([["session-1", { tabId: "history", cwd: "/work/project" }]]));
	});

	it("uses the configured provider and model and preserves the provider id on the image record", async () => {
		getImageGeneration.mockResolvedValue({
			textToImageProviderId: "remote:images",
			textToImageModelId: "google/gemini-image",
		});
		listProviders.mockResolvedValue([
			{
				id: "desktop-app:vetta",
				ownerId: "desktop-app",
				protocolVersion: 2,
				capabilities: [{
					operation: "generate",
					kind: "image",
					modes: ["text-to-image"],
					models: [{ id: "google/gemini-image", modes: ["text-to-image"] }],
				}],
			},
			{
				id: "remote:images",
				ownerId: "remote",
				protocolVersion: 2,
				displayName: "Remote Images",
				capabilities: [{ operation: "generate", kind: "image", modes: ["text-to-image"] }],
			},
		]);
		const artifact = imageArtifact("artifact-preferred", "image/png", 32);
		const job = succeededJob("job-preferred", artifact);
		submit.mockResolvedValue(job);
		wait.mockResolvedValue(job);
		persistArtifact.mockResolvedValue({
			type: "plugin-blob",
			blobId: "blob-preferred",
			url: "vetta-media://local/blob-preferred",
			mimeType: "image/png",
			sizeBytes: 32,
		});
		persist.mockResolvedValue({
			id: "blob-preferred",
			rootId: "blob-preferred",
			url: "vetta-media://local/blob-preferred",
			mimeType: "image/png",
			providerId: "remote:images",
		});

		await tool<GenerateToolInput>("generate-image").handler(toolContext({ prompt: "draw" }));

		expect(submit).toHaveBeenCalledWith(expect.objectContaining({
			providerId: "remote:images",
			modelId: "google/gemini-image",
		}));
		expect(persist).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ providerId: "remote:images" }),
		);
	});

	it("releases the temporary artifact when plugin persistence fails", async () => {
		const artifact = imageArtifact("artifact-2", "image/png", 64);
		const job = succeededJob("job-2", artifact);
		submit.mockResolvedValue(job);
		wait.mockResolvedValue(job);
		persistArtifact.mockRejectedValue(new Error("plugin storage unavailable"));

		await expect(
			tool<GenerateToolInput>("generate-image").handler(toolContext({ prompt: "draw" })),
		).rejects.toThrow("plugin storage unavailable");
		expect(releaseArtifact).toHaveBeenCalledWith(artifact);
		expect(persist).not.toHaveBeenCalled();
	});

	it("passes a local edit source as a workspace file handle", async () => {
		const artifact = imageArtifact("artifact-3", "image/webp", 96);
		const job = succeededJob("job-3", artifact);
		submit.mockResolvedValue(job);
		wait.mockResolvedValue(job);
		persistArtifact.mockResolvedValue({
			type: "plugin-blob",
			blobId: "blob-3",
			url: "vetta-media://local/blob-3",
			mimeType: "image/webp",
			sizeBytes: 96,
		});
		persist.mockResolvedValue({
			id: "blob-3",
			rootId: "blob-3",
			url: "vetta-media://local/blob-3",
			mimeType: "image/webp",
		});

		await tool<EditToolInput>("edit-image").handler(
			toolContext({ prompt: "add snow", sourceImagePath: "C:/project/source.png" }),
		);

		expect(submit).toHaveBeenCalledWith(
			expect.objectContaining({
				mode: "image-to-image",
				inputs: [
					{ kind: "image", source: { type: "workspace-file", path: "C:/project/source.png" } },
				],
			}),
		);
		expect(read).not.toHaveBeenCalled();
		expect(releaseArtifact).toHaveBeenCalledWith(artifact);
		expect(activityPanels).toEqual(new Map([["session-1", { tabId: "history", cwd: "/work/project" }]]));
	});
	it("honors the model picked in model-choice mode and reports the route back", async () => {
		getImageGeneration.mockResolvedValue({ textToImageModelChoice: true });
		listProviders.mockResolvedValue(multiModelProviders());
		mockSuccessfulArtifact("blob-model-choice");
		const selection = encodeImageModelSelection("remote:all", "gpt-image-2");

		const generated = await tool<GenerateToolInput>("generate-image").handler(
			toolContext({ prompt: "draw a castle", model: selection }),
		);

		expect(submit.mock.lastCall?.[0]).toMatchObject({
			providerId: "remote:all",
			modelId: "gpt-image-2",
			mode: "text-to-image",
		});
		expect(generated).toMatchObject({
			ok: true,
			imageModel: { providerId: "remote:all", modelId: "gpt-image-2", source: "model-choice" },
		});
	});

	it("asks for another selection instead of generating when the picked model is not usable", async () => {
		getImageGeneration.mockResolvedValue({ textToImageModelChoice: true });
		listProviders.mockResolvedValue(multiModelProviders());
		// 每次出图都计费，选错时不能提交任务：一旦提交，handler 会带着这个错误抛出。
		submit.mockRejectedValue(new Error("must not submit a billed job for an invalid selection"));

		for (const model of ["missing%3Aprovider::model", encodeImageModelSelection("remote:all", "edit-only")]) {
			const rejected = await tool<GenerateToolInput>("generate-image").handler(toolContext({ prompt: "draw", model }));

			expect(rejected).toMatchObject({
				ok: false,
				retryable: true,
				error: expect.stringContaining(model),
				availableSelections: [
					"desktop-app%3Avetta",
					encodeImageModelSelection("remote:all", "gpt-image-1"),
					encodeImageModelSelection("remote:all", "gpt-image-2"),
				],
			});
		}
	});

	it("uses automatic selection when model choice is on but no model is picked", async () => {
		getImageGeneration.mockResolvedValue({ textToImageModelChoice: true });
		listProviders.mockResolvedValue(multiModelProviders());
		mockSuccessfulArtifact("blob-auto");

		for (const model of [undefined, " "]) {
			const generated = await tool<GenerateToolInput>("generate-image").handler(toolContext({ prompt: "draw", model }));

			expect(generated).toMatchObject({
				ok: true,
				images: [expect.objectContaining({ id: "blob-auto" })],
				imageModel: { providerId: "desktop-app:vetta", source: "auto" },
			});
		}
	});

	it("ignores the model parameter unless model-choice mode is enabled", async () => {
		getImageGeneration.mockResolvedValue({
			textToImageProviderId: "remote:all",
			textToImageModelId: "gpt-image-1",
		});
		listProviders.mockResolvedValue(multiModelProviders());
		mockSuccessfulArtifact("blob-pinned");

		const generated = await tool<GenerateToolInput>("generate-image").handler(
			toolContext({ prompt: "draw", model: encodeImageModelSelection("remote:all", "gpt-image-2") }),
		);

		expect(submit.mock.lastCall?.[0]).toMatchObject({ providerId: "remote:all", modelId: "gpt-image-1" });
		expect(generated).toMatchObject({
			ok: true,
			images: [expect.objectContaining({ id: "blob-pinned" })],
			imageModel: { providerId: "remote:all", modelId: "gpt-image-1", source: "pinned" },
		});
	});

	it("uses the model-choice route for edits when image-to-image model choice is on", async () => {
		getImageGeneration.mockResolvedValue({ imageToImageModelChoice: true });
		listProviders.mockResolvedValue(multiModelProviders());
		mockSuccessfulArtifact("blob-edit-model");
		persist.mockResolvedValue({
			id: "blob-edit-model",
			rootId: "blob-edit-model",
			url: "vetta-media://local/blob-edit-model",
			mimeType: "image/png",
		});

		const generated = await tool<EditToolInput>("edit-image").handler(
			toolContext({
				prompt: "make it night",
				sourceImagePath: "C:/project/source.png",
				model: encodeImageModelSelection("remote:all", "edit-only"),
			}),
		);

		expect(submit.mock.lastCall?.[0]).toMatchObject({
			providerId: "remote:all",
			modelId: "edit-only",
			mode: "image-to-image",
		});
		expect(generated).toMatchObject({
			ok: true,
			images: [expect.objectContaining({ id: "blob-edit-model" })],
			imageModel: { providerId: "remote:all", modelId: "edit-only", source: "model-choice" },
		});
	});

	function multiModelProviders() {
		return [
			{
				id: "desktop-app:vetta",
				ownerId: "desktop-app",
				protocolVersion: 2,
				capabilities: [
					{ operation: "generate" as const, kind: "image" as const, modes: ["text-to-image" as const, "image-to-image" as const] },
				],
			},
			{
				id: "remote:all",
				ownerId: "remote",
				protocolVersion: 2,
				displayName: "Remote Images",
				capabilities: [
					{
						operation: "generate" as const,
						kind: "image" as const,
						modes: ["text-to-image" as const, "image-to-image" as const],
						models: [
							{ id: "gpt-image-1", displayName: "GPT Image 1", modes: ["text-to-image" as const, "image-to-image" as const] },
							{ id: "gpt-image-2", displayName: "GPT Image 2", modes: ["text-to-image" as const, "image-to-image" as const] },
							{ id: "edit-only", displayName: "Edit Only", modes: ["image-to-image" as const] },
						],
						defaultModelId: "gpt-image-1",
					},
				],
			},
		];
	}

	function mockSuccessfulArtifact(blobId: string): void {
		const artifact = imageArtifact(`${blobId}-artifact`, "image/png", 64);
		const job = succeededJob(`${blobId}-job`, artifact);
		submit.mockResolvedValue(job);
		wait.mockResolvedValue(job);
		persistArtifact.mockResolvedValue({
			type: "plugin-blob",
			blobId,
			url: `vetta-media://local/${blobId}`,
			mimeType: "image/png",
			sizeBytes: 64,
		});
		persist.mockResolvedValue({
			id: blobId,
			rootId: blobId,
			url: `vetta-media://local/${blobId}`,
			mimeType: "image/png",
		});
	}

});

describe("selectImageProvider", () => {
	const providers = [
		{
			id: "desktop-app:vetta",
			ownerId: "desktop-app",
			protocolVersion: 2 as const,
			capabilities: [{ operation: "generate" as const, kind: "image" as const, modes: ["text-to-image" as const] }],
		},
		{
			id: "remote:images",
			ownerId: "remote",
			protocolVersion: 2 as const,
			capabilities: [{ operation: "generate" as const, kind: "image" as const, modes: ["text-to-image" as const] }],
		},
	];

	it("prefers the configured provider over the built-in provider", () => {
		expect(selectImageProvider(providers, "text-to-image", "remote:images").id).toBe("remote:images");
	});

	it("fails closed when a configured provider is unavailable", () => {
		expect(() => selectImageProvider(providers, "text-to-image", "missing:provider")).toThrow(
			"selected image provider is unavailable",
		);
	});

	it("keeps the built-in provider as the automatic default", () => {
		expect(selectImageProvider(providers, "text-to-image").id).toBe("desktop-app:vetta");
	});
});

function imageArtifact(id: string, mimeType: string, sizeBytes: number): PluginMediaArtifact {
	return { id, kind: "image", mimeType, sizeBytes, lifetime: "temporary" };
}

function succeededJob(id: string, artifact: PluginMediaArtifact): PluginMediaJob {
	return {
		id,
		domain: "media",
		operation: "generate",
		status: "succeeded",
		artifacts: [artifact],
	};
}
