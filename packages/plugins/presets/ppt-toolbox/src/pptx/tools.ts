import type { PluginContext, PluginJsonSchema } from "@vetta-org/plugin-sdk";
import { normalizeOutline, OutlineError } from "../pptx/outline";
import { renderOutline } from "../pptx/build";
import { decodeBase64, readPptx } from "../pptx/read";
import { hasPptxExtension, isAbsolutePath, joinPath } from "./paths";
import { emitPptToolboxRefresh } from "./refresh";

/**
 * Agent 工具：`create_presentation`（大纲 → .pptx）与 `read_presentation`（.pptx → 大纲）。
 *
 * 文件一律落在会话工作区里，走 ctx.fs（受宿主项目根限制）；不弹保存对话框，
 * 也不写工作区之外——agent 产出的东西用户能在文件树里直接看到。
 */

const SCOPE_USE = ["conversation", "project", "im-claw", "cli"] as const;
/** 与 ctx.fs.readFile 的 IPC 上限同量级；再大的演示文稿不该走 agent 上下文。 */
export const MAX_PPTX_READ_BYTES = 8 * 1024 * 1024;

const slideSchema: PluginJsonSchema = {
	type: "object",
	properties: {
		title: { type: "string", description: "Slide title shown at the top." },
		bullets: {
			type: "array",
			items: { type: "string" },
			description: "Body points, 1-3 lines each. Omit or pass [] for a section divider.",
		},
		notes: { type: "string", description: "Optional speaker notes." },
	},
	required: ["title"],
	additionalProperties: false,
};

const createSchema: PluginJsonSchema = {
	type: "object",
	properties: {
		fileName: { type: "string", description: "File name only, no directory. The .pptx extension is optional." },
		title: { type: "string", description: "Deck title for the cover slide." },
		subtitle: { type: "string", description: "Optional subtitle for the cover slide." },
		slides: { type: "array", items: slideSchema, description: "Content slides, in order. The cover is generated automatically." },
		accentColor: { type: "string", description: "Theme accent as #RRGGBB. Defaults to an Office orange." },
		aspect: { type: "string", enum: ["16:9", "4:3"], description: "Slide aspect ratio. Defaults to 16:9." },
		overwrite: {
			type: "boolean",
			description: "Replace an existing file with the same name. Defaults to false; only pass true after the user agrees to overwrite.",
		},
	},
	required: ["fileName", "title", "slides"],
	additionalProperties: false,
};

const readSchema: PluginJsonSchema = {
	type: "object",
	properties: {
		path: { type: "string", description: "Absolute path to a .pptx file inside the workspace." },
	},
	required: ["path"],
	additionalProperties: false,
};

export const CREATE_TOOL_DESCRIPTION = `Create a PowerPoint (.pptx) file from a slide outline and save it in the workspace.
Use for: when the user asks for a presentation, slides, a deck, or a PPT to be produced as a file.
An existing file with the same name is never replaced unless overwrite is true, so pick a new fileName instead of guessing.
Each slide = title + bullets + optional notes; keep bullets short (one idea per bullet, max 12 per slide, max 60 slides).
Do NOT use for: editing an existing deck (use read_presentation first, then create a new file), PDF export, or for merely explaining slide content without writing a file.
The file is written to the session working directory; the result returns the absolute path so you can reference it.`;

export const READ_TOOL_DESCRIPTION = `Extract slide titles, bullets and speaker notes from an existing .pptx file.
Use for: when the user references an existing PowerPoint file and wants a summary, a rewrite, or a new version based on it.
Do NOT use for: creating a deck from scratch (use create_presentation), non-pptx files, or files outside the workspace.`;

function isOutlineError(error: unknown): error is OutlineError {
	return error instanceof OutlineError;
}

/**
 * 只接受以 .pptx 结尾的绝对路径。扩展名先判一次，省得读完几 MB 才发现不是 PPT；
 * 绝对路径再判一次，让「相对路径」在边界上失败，而不是变成宿主里一次含义不明的读盘。
 */
export function assertReadablePath(path: string): void {
	if (typeof path !== "string" || !path.trim()) throw new Error("path is required");
	if (!hasPptxExtension(path)) throw new Error("Only .pptx files are supported");
	if (!isAbsolutePath(path)) throw new Error(`path must be absolute, got: ${path}`);
}

export function registerPptTools(ctx: PluginContext): void {
	ctx.agent.registerTool<Record<string, unknown>>({
		id: "create-presentation",
		name: "create_presentation",
		label: "%tool.create_presentation%",
		description: CREATE_TOOL_DESCRIPTION,
		parameters: createSchema,
		timeoutMs: 60_000,
		scope_use: SCOPE_USE,
		handler: async ({ session, trigger }) => {
			let outline: ReturnType<typeof normalizeOutline>;
			try {
				outline = normalizeOutline(trigger.input);
			} catch (error) {
				if (isOutlineError(error)) return { ok: false, retryable: true, error: error.message };
				throw error;
			}
			// cwd 的分隔符风格随平台走：Windows 的 `C:\work` 拼出 `C:\work\a.pptx`。
			const target = joinPath(session.cwd, outline.fileName);
			const overwrite = (trigger.input as { overwrite?: unknown }).overwrite === true;
			if (!overwrite) {
				// 覆盖不可逆：默认不覆盖，让模型换名字，或先问过用户再传 overwrite。
				const existing = await ctx.fs.stat(target);
				if (existing) {
					return {
						ok: false,
						retryable: true,
						error: `${outline.fileName} already exists in the working directory. Use a different fileName, or pass overwrite: true after the user agrees.`,
					};
				}
			}
			const base64 = await renderOutline(outline);
			await ctx.fs.writeFile(target, base64, "base64");
			// 面板若正开着，写完就能看到新文件，不必等这一轮结束。
			emitPptToolboxRefresh();
			return {
				ok: true,
				path: target,
				slideCount: outline.slides.length + 1,
				summary: `Created ${outline.fileName} with ${outline.slides.length + 1} slides (including the cover).`,
			};
		},
	});

	ctx.agent.registerTool<{ path: string }>({
		id: "read-presentation",
		name: "read_presentation",
		label: "%tool.read_presentation%",
		description: READ_TOOL_DESCRIPTION,
		parameters: readSchema,
		timeoutMs: 30_000,
		scope_use: SCOPE_USE,
		handler: async ({ trigger }) => {
			assertReadablePath(trigger.input.path);
			const file = await ctx.fs.readBinaryFile(trigger.input.path);
			if (file.size > MAX_PPTX_READ_BYTES) {
				return { ok: false, retryable: false, error: `File is too large to read (${file.size} bytes; limit ${MAX_PPTX_READ_BYTES})` };
			}
			const presentation = await readPptx(decodeBase64(file.data));
			return {
				ok: true,
				path: trigger.input.path,
				slideCount: presentation.slideCount,
				slides: presentation.slides,
			};
		},
	});
}
