import type {
	PluginContext,
	PluginImageRef,
	PluginMediaArtifact,
	PluginMediaGenerationMode,
	PluginMediaInput,
	PluginMediaProviderDescriptor,
	PluginStoredBlobRef,
} from "@vetta-org/plugin-sdk";
import { PluginMediaError } from "@vetta-org/plugin-sdk";
import type { ImageRepository } from "./image-repository";
import {
	type ImageMode,
	isModelChoiceEnabled,
	listImageModelChoices,
	MAX_LISTED_MODEL_CHOICES,
	resolveImageModelChoice,
	supportsImageMode,
} from "./model-choice";
import { EDIT_IMAGE_TOOL_DESCRIPTION, GENERATE_IMAGE_TOOL_DESCRIPTION } from "./tool-descriptions";

interface GenerateImageInput {
	description?: string;
	prompt: string;
	size?: string;
	model?: string;
}

interface EditImageInput extends GenerateImageInput {
	sourceImageId?: string;
	sourceImagePath?: string;
}

const PREVIEW_CARD_TYPE = "image-gen:preview";
/**
 * 图片卡片固定显示在回复下方，默认再贴进正文就会看到两份；
 * 但对比、逐张讲解这类回复，图放在对应文字旁才好读，所以留出例外。
 */
const ALREADY_SHOWN_NOTE =
	"The user already sees the image(s) in a card below your reply, so by default do not embed them again when simply presenting the result. " +
	"Exception, in this and later replies: when the user asks to compare versions, wants images explained one by one, or asks for images inline with the text, place each relevant image next to the text about it as a Markdown image, using its exact `url` from the tool result.";
const IMAGE_REFS_OPEN = "<vetta-images>";
const IMAGE_REFS_CLOSE = "</vetta-images>";
const SCOPE_USE = ["im-claw", "conversation", "project", "cli"] as const;
const HISTORY_TAB_ID = "history";
const BUILTIN_VETTA_PROVIDER_ID = "desktop-app:vetta";
const AUTO_PROVIDER_ID = "__auto__";

const sizeSchema = {
	type: "string",
	description:
		"Output dimensions as WIDTHxHEIGHT. Choose a size matching the requested aspect ratio; omit for 1024x1024.",
};

const modelSchema = {
	type: "string",
	description:
		"Optional image-model selector id from the available image models list. Only honored when the image-generation setting for this operation is 'Let Agent choose'; ignored otherwise. Omit to use the default automatic selection.",
};

const generateParameters = {
	type: "object",
	properties: {
		description: { type: "string", description: "Short description of this tool call." },
		prompt: {
			type: "string",
			description:
				"Detailed English image prompt including subject, style, lighting, and composition.",
		},
		size: sizeSchema,
		model: modelSchema,
	},
	required: ["prompt"],
	additionalProperties: false,
};

const editParameters = {
	type: "object",
	properties: {
		description: { type: "string", description: "Short description of this tool call." },
		prompt: {
			type: "string",
			description: "Clear English instruction describing only the requested source-image changes.",
		},
		sourceImageId: {
			type: "string",
			description:
				`Generated image id from the latest ${IMAGE_REFS_OPEN} marker or the attached edit target.`,
		},
		sourceImagePath: {
			type: "string",
			description:
				"Absolute local image path. Use this instead of sourceImageId for uploaded or attached files.",
		},
		size: sizeSchema,
		model: modelSchema,
	},
	required: ["prompt"],
	additionalProperties: false,
};

function cards(images: PluginImageRef[]): unknown[] {
	if (images.length === 0) return [];
	return [
		{
			type: PREVIEW_CARD_TYPE,
			key: images[0]?.rootId,
			payload: { images },
		},
	];
}

interface ImageModelRoute {
	readonly providerId: string;
	readonly modelId?: string;
	readonly source: "model-choice" | "auto" | "pinned";
}

function result(kind: "generated" | "edited", images: PluginImageRef[], imageModel: ImageModelRoute): Record<string, unknown> {
	const marker =
		images.length > 0
			? `${IMAGE_REFS_OPEN}${JSON.stringify(images)}${IMAGE_REFS_CLOSE} ${ALREADY_SHOWN_NOTE}`
			: "";
	return {
		ok: images.length > 0,
		summary:
			kind === "generated"
				? `Generated ${images.length} image(s). ${marker}`
				: `Edited ${images.length} image(s). ${marker}`,
		images,
		cards: cards(images),
		// 回传本次实际使用的模型，模型下一轮才能判断沿用还是换一个。
		imageModel: {
			providerId: imageModel.providerId,
			...(imageModel.modelId ? { modelId: imageModel.modelId } : {}),
			source: imageModel.source,
		},
	};
}

/**
 * 把网关的业务失败翻译成给模型看的结论。
 *
 * 这些不是异常而是常规业务分支：额度用尽、档位不含图像生成、服务端未配置模型，
 * 抛错只会让模型反复重试。`retryable: false` 明确告诉它换一条路（改成文字描述、
 * 或提示用户去升级订阅），而不是再打一次必然失败的请求。
 */
function mediaFailure(error: PluginMediaError): Record<string, unknown> {
	const message = ((): string => {
		switch (error.code) {
			case "quota-exhausted":
				return "The user's Vetta subscription quota is used up, so no image can be produced right now. Tell the user their image quota is exhausted and when it resets, and do not retry.";
			case "not-entitled":
				return "The user's current Vetta plan does not include image generation. Tell the user to upgrade their subscription, and do not retry.";
			case "provider-unavailable":
			case "operation-unsupported":
				return "No installed media provider can perform this image operation. Tell the user that image generation is unavailable, and do not retry.";
			default:
				return `Image generation failed: ${error.message}`;
		}
	})();
	return { ok: false, retryable: false, error: message };
}

function dimensionsFromSize(size: string | undefined): { width: number; height: number } | undefined {
	const match = /^(\d+)x(\d+)$/.exec(size?.trim() ?? "");
	if (!match) return undefined;
	const width = Number(match[1]);
	const height = Number(match[2]);
	return width > 0 && height > 0 ? { width, height } : undefined;
}

/** 模型传了当前不可用的选择 id：不出图，让它从最新清单里重选。 */
class InvalidImageModelChoiceError extends Error {
	constructor(
		readonly requested: string,
		readonly availableSelections: readonly string[],
	) {
		super(`Image model selection is not available: ${requested}`);
		this.name = "InvalidImageModelChoiceError";
	}
}

function generationFailure(error: unknown): Record<string, unknown> {
	if (error instanceof PluginMediaError) return mediaFailure(error);
	if (error instanceof InvalidImageModelChoiceError) {
		return {
			ok: false,
			retryable: true,
			error: `${error.message}. No image was produced. Retry with one of availableSelections as \`model\`, or omit \`model\` to use the default automatic selection.`,
			availableSelections: error.availableSelections,
		};
	}
	throw error;
}

export function selectImageProvider(
	providers: readonly PluginMediaProviderDescriptor[],
	mode: PluginMediaGenerationMode,
	preferredProviderId?: string,
): PluginMediaProviderDescriptor {
	const candidates = providers.filter((provider) => supportsImageMode(provider, mode));
	if (preferredProviderId && preferredProviderId !== AUTO_PROVIDER_ID) {
		const preferred = candidates.find((provider) => provider.id === preferredProviderId);
		if (preferred) return preferred;
		throw new PluginMediaError({
			code: "provider-unavailable",
			message: `The selected image provider is unavailable or does not support ${mode}: ${preferredProviderId}`,
			retryable: false,
		});
	}
	const provider = candidates.find((candidate) => candidate.id === BUILTIN_VETTA_PROVIDER_ID) ?? candidates[0];
	if (!provider) {
		throw new PluginMediaError({
			code: "provider-unavailable",
			message: `No media provider supports ${mode}`,
			retryable: false,
		});
	}
	return provider;
}

type ImageGenerateCapability = Extract<
	PluginMediaProviderDescriptor["capabilities"][number],
	{ operation: "generate" }
>;

function imageCapabilities(
	provider: PluginMediaProviderDescriptor,
	mode: PluginMediaGenerationMode,
): ImageGenerateCapability[] {
	return provider.capabilities.filter(
		(capability): capability is ImageGenerateCapability =>
			capability.operation === "generate" && capability.kind === "image" && capability.modes.includes(mode),
	);
}

export function selectImageModel(
	provider: PluginMediaProviderDescriptor,
	mode: PluginMediaGenerationMode,
	preferredModelId?: string,
): string | undefined {
	const capabilities = imageCapabilities(provider, mode);
	if (preferredModelId) {
		const available = capabilities.some(
			(capability) =>
				!capability.models ||
				capability.models.some((model) => model.id === preferredModelId && model.modes.includes(mode)),
		);
		if (!available) {
			throw new PluginMediaError({
				code: "provider-unavailable",
				message: `The selected image model is unavailable or does not support ${mode}: ${preferredModelId}`,
				retryable: false,
			});
		}
		return preferredModelId;
	}
	return capabilities
		.map((capability) => {
			const preferred = capability.models?.find(
				(model) => model.id === capability.defaultModelId && model.modes.includes(mode),
			);
			return preferred?.id ?? capability.models?.find((model) => model.modes.includes(mode))?.id;
		})
		.find((modelId): modelId is string => modelId !== undefined);
}

async function findProviderAndModel(
	ctx: PluginContext,
	mode: ImageMode,
	requestedSelection: string | undefined,
): Promise<ImageModelRoute> {
	const providers = await ctx.media.listProviders();
	const settings = await ctx.official.agent.getImageGeneration();
	if (isModelChoiceEnabled(settings, mode)) {
		const requested = requestedSelection?.trim();
		if (requested) {
			const selected = resolveImageModelChoice(providers, mode, requested);
			if (!selected) {
				// 不静默回退：自动选择会优先内置服务，可能消耗用户没打算用的额度。
				throw new InvalidImageModelChoiceError(
					requested,
					listImageModelChoices(providers, mode)
						.slice(0, MAX_LISTED_MODEL_CHOICES)
						.map((choice) => choice.selectionId),
				);
			}
			const provider = providers.find((candidate) => candidate.id === selected.providerId);
			return {
				providerId: selected.providerId,
				modelId: selected.modelId ?? (provider ? selectImageModel(provider, mode, undefined) : undefined),
				source: "model-choice",
			};
		}
		// 未传时走默认自动选择。
		const provider = selectImageProvider(providers, mode, undefined);
		return { providerId: provider.id, modelId: selectImageModel(provider, mode, undefined), source: "auto" };
	}
	const preferredProviderId = mode === "text-to-image" ? settings.textToImageProviderId : settings.imageToImageProviderId;
	const preferredModelId = mode === "text-to-image" ? settings.textToImageModelId : settings.imageToImageModelId;
	const provider = selectImageProvider(providers, mode, preferredProviderId);
	return {
		providerId: provider.id,
		modelId: selectImageModel(provider, mode, preferredModelId),
		source: preferredProviderId ? "pinned" : "auto",
	};
}

function requireImageArtifact(artifact: PluginMediaArtifact | undefined): PluginMediaArtifact {
	if (!artifact || artifact.kind !== "image") {
		throw new PluginMediaError({
			code: "provider-failed",
			message: "Media provider did not return an image artifact",
			retryable: false,
		});
	}
	return artifact;
}

async function generateThroughMedia(
	ctx: PluginContext,
	input: { prompt: string; size?: string; model?: string },
	source?: PluginMediaInput,
): Promise<{ blob: PluginStoredBlobRef; providerId: string; imageModel: ImageModelRoute }> {
	const mode: ImageMode = source ? "image-to-image" : "text-to-image";
	const route = await findProviderAndModel(ctx, mode, input.model);
	const submitted = await ctx.media.submit({
		operation: "generate",
		providerId: route.providerId,
		kind: "image",
		mode,
		prompt: input.prompt,
		modelId: route.modelId,
		dimensions: dimensionsFromSize(input.size),
		inputs: source ? [source] : [],
	});
	const job = await ctx.jobs.wait(submitted, { pollIntervalMs: 1_000 });
	if (job.status === "failed" && job.error) throw new PluginMediaError(job.error);
	if (job.status === "cancelled") {
		throw new PluginMediaError({ code: "cancelled", message: "Image generation was cancelled", retryable: false });
	}
	const artifact = requireImageArtifact(job.artifacts[0]);
	try {
		const saved = await ctx.artifacts.persist(artifact, { type: "plugin-blob" });
		if (saved.type !== "plugin-blob") throw new Error("Generated image was not saved to plugin storage");
		return {
			blob: { id: saved.blobId, url: saved.url, mimeType: saved.mimeType },
			providerId: route.providerId,
			imageModel: route,
		};
	} finally {
		await ctx.artifacts.release(artifact).catch(() => undefined);
	}
}

/**
 * 生成完跳到历史标签卡。带上触发会话：用户同时开着别的会话时，后台会话不会在用户
 * 眼前打开面板，宿主等用户切过去再打开（Plugin API 2.14.0）。
 */
function openHistoryTab(ctx: PluginContext, session: { readonly id: string; readonly cwd: string }): void {
	ctx.ui.openActivityTab(HISTORY_TAB_ID, { cwd: session.cwd, sessionId: session.id });
}

export function registerImageTools(ctx: PluginContext, repository: ImageRepository): void {
	ctx.agent.registerTool<GenerateImageInput>({
		id: "generate-image",
		name: "generate_image",
		label: "%tool.generate_image%",
		description: GENERATE_IMAGE_TOOL_DESCRIPTION,
		parameters: generateParameters,
		presentsUi: true,
		timeoutMs: 300_000,
		scope_use: SCOPE_USE,
		handler: async ({ session, trigger }) => {
			let generated: { blob: PluginStoredBlobRef; providerId: string; imageModel: ImageModelRoute };
			try {
				generated = await generateThroughMedia(ctx, trigger.input);
			} catch (error) {
				return generationFailure(error);
			}
			const image = await repository.persist(generated.blob, {
				providerId: generated.providerId,
				sessionId: session.id,
			});
			openHistoryTab(ctx, session);
			return result("generated", [image], generated.imageModel);
		},
	});

	ctx.agent.registerTool<EditImageInput>({
		id: "edit-image",
		name: "edit_image",
		label: "%tool.edit_image%",
		description: EDIT_IMAGE_TOOL_DESCRIPTION,
		parameters: editParameters,
		presentsUi: true,
		timeoutMs: 300_000,
		scope_use: SCOPE_USE,
		handler: async ({ session, trigger }) => {
			const input = trigger.input;
			if (!input.sourceImageId && !input.sourceImagePath) {
				return {
					ok: false,
					retryable: true,
					error: "Provide sourceImageId or sourceImagePath.",
				};
			}
			if (input.sourceImageId && input.sourceImagePath) {
				return {
					ok: false,
					retryable: true,
					error: "Provide exactly one image source.",
				};
			}
			const generatedSource = input.sourceImageId
				? await repository.read(input.sourceImageId)
				: null;
			const source: PluginMediaInput | null = generatedSource
				? {
						kind: "image",
						mimeType: generatedSource.mimeType,
						source: { type: "plugin-blob", blobId: generatedSource.id },
					}
				: input.sourceImagePath
					? { kind: "image", source: { type: "workspace-file", path: input.sourceImagePath } }
					: null;
			if (!source) throw new Error("Image source was not found");
			let generated: { blob: PluginStoredBlobRef; providerId: string; imageModel: ImageModelRoute };
			try {
				generated = await generateThroughMedia(ctx, {
					prompt: input.prompt,
					size: input.size,
					model: input.model,
				}, source);
			} catch (error) {
				return generationFailure(error);
			}
			const sourceLineage = input.sourceImageId
				? await repository.lineage(input.sourceImageId)
				: [];
			const rootId = sourceLineage[0]?.rootId;
			const image = await repository.persist(generated.blob, {
				rootId,
				parent: input.sourceImageId,
				providerId: generated.providerId,
				sessionId: session.id,
			});
			openHistoryTab(ctx, session);
			return result("edited", [image], generated.imageModel);
		},
	});
}
