import type { PluginContext } from "@vetta-org/plugin-sdk";
import { describe, expect, it } from "vitest";
import { normalizeOutline } from "../src/pptx/outline";
import { renderOutline } from "../src/pptx/build";
import { decodeBase64, readPptx } from "../src/pptx/read";
import { registerPptTools } from "../src/pptx/tools";

interface RegisteredTool {
	name: string;
	label?: string;
	description: string;
	scope_use?: readonly string[];
	handler: (context: unknown) => Promise<unknown>;
}

interface FakeFile {
	data: string;
	size?: number;
}

function createFakeContext(files: Map<string, FakeFile> = new Map()) {
	const tools = new Map<string, RegisteredTool>();
	const writeFile = async (path: string, content: string, _encoding?: string): Promise<void> => {
		files.set(path, { data: content });
	};
	const ctx = {
		agent: {
			registerTool: (tool: RegisteredTool) => {
				tools.set(tool.name ?? "", tool);
			},
		},
		fs: {
			writeFile,
			stat: async (path: string) => {
				const file = files.get(path);
				if (!file) return null;
				return { size: file.size ?? decodeBase64(file.data).length, modifiedAt: 1_700_000_000_000 };
			},
			readBinaryFile: async (path: string) => {
				const file = files.get(path);
				if (!file) throw new Error(`ENOENT: ${path}`);
				return {
					data: file.data,
					mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
					size: file.size ?? decodeBase64(file.data).length,
				};
			},
		},
	};
	registerPptTools(ctx as unknown as PluginContext);
	return { ctx, tools, writeFile, files };
}

const session = { id: "session-1", cwd: "/work/deck" };

describe("工具注册", () => {
	it("注册两个工具，都带 i18n label 与显式 scope", () => {
		const { tools } = createFakeContext();
		expect(Array.from(tools.keys())).toEqual(["create_presentation", "read_presentation"]);
		for (const tool of tools.values()) {
			expect(tool.label).toMatch(/^%tool\.[a-z_]+%$/);
			expect(tool.scope_use).toEqual(["conversation", "project", "im-claw", "cli"]);
			expect(tool.description.length).toBeGreaterThan(40);
		}
	});
});

describe("create_presentation", () => {
	it("在工作目录写出可回读的 .pptx（POSIX 路径）", async () => {
		const { tools, files } = createFakeContext();
		const tool = tools.get("create_presentation");
		if (!tool) throw new Error("tool not registered");
		const result = (await tool.handler({
			session,
			trigger: {
				input: {
					fileName: "季度复盘",
					title: "Q4 复盘",
					slides: [{ title: "亮点", bullets: ["营收 ↑ 20%"], notes: "讲 3 分钟" }],
				},
			},
		})) as { ok: boolean; path: string; slideCount: number };

		expect(result.ok).toBe(true);
		expect(result.path).toBe("/work/deck/季度复盘.pptx");
		expect(result.slideCount).toBe(2);

		// 断言落在磁盘事实：路径正确、内容是一份能读回的稿子。
		const written = files.get("/work/deck/季度复盘.pptx");
		expect(written).toBeTruthy();
		const presentation = await readPptx(decodeBase64(written?.data ?? ""));
		expect(presentation.slides.map((slide) => slide.title)).toEqual(["Q4 复盘", "亮点"]);
	});

	it("Windows 工作目录沿用反斜杠，不混入正斜杠", async () => {
		const { tools, files } = createFakeContext();
		const tool = tools.get("create_presentation");
		if (!tool) throw new Error("tool not registered");
		const result = (await tool.handler({
			session: { id: "s", cwd: "C:\\Users\\me\\deck" },
			trigger: { input: { fileName: "deck.pptx", title: "T", slides: [{ title: "S" }] } },
		})) as { path: string };
		expect(result.path).toBe("C:\\Users\\me\\deck\\deck.pptx");
		expect(files.has("C:\\Users\\me\\deck\\deck.pptx")).toBe(true);
		expect(Array.from(files.keys()).every((path) => !path.includes("/"))).toBe(true);
	});

	it("同名文件已存在时默认拒绝覆盖，并提示换名字", async () => {
		const original = "AAAA";
		const { tools, files } = createFakeContext(new Map([["/work/deck/existing.pptx", { data: original }]]));
		const tool = tools.get("create_presentation");
		if (!tool) throw new Error("tool not registered");
		const result = (await tool.handler({
			session,
			trigger: { input: { fileName: "existing", title: "T", slides: [{ title: "S" }] } },
		})) as { ok: boolean; retryable: boolean; error: string };
		expect(result).toMatchObject({ ok: false, retryable: true });
		expect(result.error).toMatch(/already exists/);
		// 原文件一个字节都没动。
		expect(files.get("/work/deck/existing.pptx")?.data).toBe(original);
	});

	it("用户同意后 overwrite: true 才覆盖", async () => {
		const { tools, files } = createFakeContext(new Map([["/work/deck/existing.pptx", { data: "AAAA" }]]));
		const tool = tools.get("create_presentation");
		if (!tool) throw new Error("tool not registered");
		const result = (await tool.handler({
			session,
			trigger: { input: { fileName: "existing", title: "T", slides: [{ title: "S" }], overwrite: true } },
		})) as { ok: boolean; path: string };
		expect(result.ok).toBe(true);
		const replaced = files.get("/work/deck/existing.pptx");
		expect(replaced?.data.length).toBeGreaterThan(1000);
		expect((await readPptx(decodeBase64(replaced?.data ?? ""))).slideCount).toBe(2);
	});

	it("大纲非法时返回可重试错误且不写文件", async () => {
		const { tools, files } = createFakeContext();
		const tool = tools.get("create_presentation");
		if (!tool) throw new Error("tool not registered");
		const result = (await tool.handler({
			session,
			trigger: { input: { fileName: "deck", title: "", slides: [] } },
		})) as { ok: boolean; retryable: boolean; error: string };
		expect(result).toMatchObject({ ok: false, retryable: true });
		expect(result.error).toMatch(/non-empty|must not be empty/);
		expect(files.size).toBe(0);
	});
});

describe("read_presentation", () => {
	it("读回已有演示文稿的标题、要点与备注", async () => {
		const outline = normalizeOutline({
			fileName: "existing",
			title: "Existing",
			slides: [{ title: "Second", bullets: ["a", "b"], notes: "note" }],
		});
		const base64 = await renderOutline(outline);
		const { tools } = createFakeContext(new Map([["/work/deck/existing.pptx", { data: base64 }]]));
		const tool = tools.get("read_presentation");
		if (!tool) throw new Error("tool not registered");
		const result = (await tool.handler({ trigger: { input: { path: "/work/deck/existing.pptx" } } })) as {
			ok: boolean;
			slideCount: number;
			slides: { title: string; bullets: string[]; notes: string }[];
		};
		expect(result.ok).toBe(true);
		expect(result.slideCount).toBe(2);
		expect(result.slides[1]).toMatchObject({ title: "Second", bullets: ["a", "b"], notes: "note" });
	});

	it("拒绝相对路径与非 pptx（在边界上失败，不落到磁盘读）", async () => {
		const { tools } = createFakeContext();
		const tool = tools.get("read_presentation");
		if (!tool) throw new Error("tool not registered");
		await expect(tool.handler({ trigger: { input: { path: "out/deck.pptx" } } })).rejects.toThrow(/absolute/);
		await expect(tool.handler({ trigger: { input: { path: "/work/deck/notes.md" } } })).rejects.toThrow(/pptx/);
	});

	it("超过读取上限时返回不可重试错误，不解析文件", async () => {
		const { tools } = createFakeContext(new Map([["/work/deck/big.pptx", { data: "AAAA", size: 9 * 1024 * 1024 }]]));
		const tool = tools.get("read_presentation");
		if (!tool) throw new Error("tool not registered");
		const result = (await tool.handler({ trigger: { input: { path: "/work/deck/big.pptx" } } })) as {
			ok: boolean;
			retryable: boolean;
		};
		expect(result).toMatchObject({ ok: false, retryable: false });
	});
});
