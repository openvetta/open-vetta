import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginFsEntry } from "@vetta-org/plugin-sdk";

/**
 * 面板的用户行为测试：注入窄 fake 的宿主能力，断言用户能看到什么、宿主收到了什么状态，
 * 而不是断言内部 hook 被调了几次。
 */

const conversation = { cwd: "/work/deck" as string | null, isStreaming: false };
/** 宿主侧的提示词附件状态；挂载与取消都写回这里，测试再读它判断结果。 */
const attachment: { current: { id: string; label: string } | null } = { current: null };

vi.mock("@vetta-org/plugin-sdk", () => ({
	useActiveConversation: () => conversation,
	usePromptAttachment: () => attachment.current,
	useTranslation: () => ({
		t: (key: string, params?: Record<string, string | number>) =>
			params ? `${key}:${JSON.stringify(params)}` : key,
	}),
}));

vi.mock("@vetta-org/ui", () => ({
	Button: ({ children, ...props }: { children?: ReactNode }) => createElement("button", props, children),
}));

const { PptToolboxPanel, setPptToolboxRuntime } = await import("../src/PptToolboxPanel");

function entry(name: string, patch: Partial<PluginFsEntry> = {}): PluginFsEntry {
	return { name, path: `/work/deck/${name}`, isDirectory: false, size: 2048, modifiedAt: 1_700_000_000_000, ...patch };
}

function createRuntime(source: { entries: PluginFsEntry[] } | Error) {
	const opened: string[] = [];
	const runtime = {
		readDir: async (): Promise<PluginFsEntry[]> => {
			if (source instanceof Error) throw source;
			return source.entries;
		},
		preview: (path: string): void => {
			opened.push(path);
		},
		attachPrompt: (label: string): void => {
			attachment.current = { id: "ppt-toolbox:create", label };
		},
		clearPrompt: (): void => {
			attachment.current = null;
		},
	};
	return { runtime, opened };
}

beforeEach(() => {
	conversation.cwd = "/work/deck";
	conversation.isStreaming = false;
	attachment.current = null;
});

afterEach(() => {
	cleanup();
	setPptToolboxRuntime(null);
});

describe("PPT 工具箱面板", () => {
	it("列出工作目录里的 .pptx，点击行打开对应文件", async () => {
		const { runtime, opened } = createRuntime({
			entries: [entry("季度复盘.pptx"), entry("notes.md"), entry("旧稿.PPTX", { path: "/work/deck/旧稿.PPTX" })],
		});
		setPptToolboxRuntime(runtime);
		render(<PptToolboxPanel />);

		const row = await screen.findByText("季度复盘.pptx");
		expect(screen.getByText("旧稿.PPTX")).toBeTruthy();
		expect(screen.queryByText("notes.md")).toBeNull();

		fireEvent.click(row);
		expect(opened).toEqual(["/work/deck/季度复盘.pptx"]);
	});

	it("空目录时给出引导，点击按钮挂上一次性生成意图", async () => {
		const { runtime } = createRuntime({ entries: [] });
		setPptToolboxRuntime(runtime);
		render(<PptToolboxPanel />);

		const button = await screen.findByText("panel.attach.label");
		expect(screen.getByText("panel.empty")).toBeTruthy();
		fireEvent.click(button);
		expect(attachment.current).toEqual({ id: "ppt-toolbox:create", label: "panel.attach.label" });
	});

	it("已挂载同一意图时，再点一次是取消", async () => {
		const { runtime } = createRuntime({ entries: [] });
		setPptToolboxRuntime(runtime);
		attachment.current = { id: "ppt-toolbox:create", label: "panel.attach.label" };
		render(<PptToolboxPanel />);

		fireEvent.click(await screen.findByText("panel.attach.cancel"));
		expect(attachment.current).toBeNull();
	});

	it("没有会话时不列文件，并提示先打开会话", async () => {
		conversation.cwd = null;
		const { runtime } = createRuntime({ entries: [] });
		setPptToolboxRuntime(runtime);
		render(<PptToolboxPanel />);

		expect(await screen.findByText("panel.noSession")).toBeTruthy();
		expect(screen.queryByText("panel.attach.label")).toBeNull();
	});

	it("目录读取失败时展示错误，而不是空白列表", async () => {
		const { runtime } = createRuntime(new Error("EACCES: denied"));
		setPptToolboxRuntime(runtime);
		render(<PptToolboxPanel />);

		expect(await screen.findByText("panel.error")).toBeTruthy();
		expect(screen.getByText("EACCES: denied")).toBeTruthy();
	});

	it("工具写完文件派发刷新事件后，新文件出现在列表里", async () => {
		const source = { entries: [] as PluginFsEntry[] };
		const { runtime } = createRuntime(source);
		setPptToolboxRuntime(runtime);
		render(<PptToolboxPanel />);
		expect(await screen.findByText("panel.empty")).toBeTruthy();

		source.entries = [entry("刚生成.pptx")];
		window.dispatchEvent(new Event("ppt-toolbox:refresh"));
		expect(await screen.findByText("刚生成.pptx")).toBeTruthy();
		await waitFor(() => expect(screen.queryByText("panel.empty")).toBeNull());
	});
});
