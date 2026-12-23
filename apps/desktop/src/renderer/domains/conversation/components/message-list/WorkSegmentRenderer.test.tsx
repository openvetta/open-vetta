// @vitest-environment jsdom
import { Provider, createStore } from "jotai";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import type * as ThemeChat from "@vetta-org/theme-ui/chat";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) => {
			if (key === "messageList.progressGroup.fallbackTitle") return "正在处理";
			if (key === "messageList.progressGroup.genericRunning") return "正在处理…";
			if (key === "messageList.progressGroup.worked") return "工作过程";
			if (key === "messageList.progressGroup.workedFor") return `工作了${values?.duration}`;
			if (key === "messageList.duration.seconds") return `${values?.seconds}秒`;
			if (key === "messageList.progressGroup.thinking") return "正在思考";
			if (key === "messageList.progressGroup.thinkingLabel") return "思考";
			return key;
		},
	}),
}));

vi.mock("@vetta-org/theme-ui/chat/ProgressGroupView", async (importOriginal) => ({
	...(await importOriginal<typeof ThemeChat>()),
	ProgressGroup: {
		Root: ({ children, done }: { children: ReactNode; done: boolean }) => (
			<div data-group-status={done ? "done" : "running"}>{children}</div>
		),
		Frame: ({ children }: { children: ReactNode }) => <div>{children}</div>,
		Trigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
		Status: () => <span data-testid="group-status" />,
		Title: ({ children }: { children: ReactNode }) => <span data-testid="group-title">{children}</span>,
		Chevron: () => null,
		Content: ({ children }: { children: ReactNode }) => <>{children}</>,
		RowRoot: ({ children }: { children: ReactNode }) => <div data-testid="stage-row">{children}</div>,
		RowFrame: ({ children }: { children: ReactNode }) => <div>{children}</div>,
		RowTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
		RowStatus: () => null,
		RowText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
		RowChevron: () => null,
		RowContent: ({ children }: { children: ReactNode }) => <>{children}</>,
	},
	SegmentShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("../blocks/ErrorBlock", () => ({ ErrorBlockView: () => null }));
vi.mock("../blocks/TextBlock", () => ({ TextBlockView: () => null }));
vi.mock("../blocks/ToolCallBlock", () => ({
	ToolCallBlockView: ({ block }: { block: { toolName: string } }) => (
		<span data-testid="tool-details" data-embedded="no" data-tool={block.toolName} />
	),
	EmbeddedToolCallBlockView: ({ block }: { block: { toolName: string } }) => (
		<span data-testid="tool-details" data-embedded="yes" data-tool={block.toolName} />
	),
}));
vi.mock("../blocks/tool-views/shared/parse-tool", () => ({
	toolLabel: (block: { toolName: string }) => ({ name: `工具 ${block.toolName}`, detail: "" }),
}));

import type { ThinkingBlock, ToolCallBlock } from "@shared/store/atoms";
import type { ProgressGroupSegment, WorkSegment } from "./progressGroupModel";
import { groupBlocksForWork, workSegmentKey } from "./progressGroupModel";
import { WorkSegmentRenderer } from "./WorkSegmentRenderer";

function tool(toolName: string, overrides: Partial<ToolCallBlock> = {}): ToolCallBlock {
	return {
		type: "tool_call",
		toolCallId: `tool-${toolName}`,
		toolName,
		args: {},
		status: "pending",
		...overrides,
	};
}

function thinking(text: string): ThinkingBlock {
	return { type: "thinking", id: "thinking-1", text };
}

function stage(
	blocks: ProgressGroupSegment["blocks"],
	overrides: Partial<ProgressGroupSegment> = {},
): ProgressGroupSegment {
	return {
		type: "progress_group",
		id: "stage-1",
		stageId: "stage-1",
		label: "核对项目",
		closed: false,
		blocks,
		...overrides,
	};
}

function renderSegment(segment: ProgressGroupSegment, isLiveActivity = true): void {
	render(
		<Provider store={createStore()}>
			<WorkSegmentRenderer segment={segment} isLiveActivity={isLiveActivity} />
		</Provider>,
	);
}

describe("WorkSegmentRenderer live activity", () => {
	it("用当前工具阶段取代运行中阶段的笼统标题", () => {
		renderSegment(stage([tool("read", { currentPhase: "正在解析配置文件" })]));

		expect(screen.getByTestId("group-title").textContent).toBe("正在解析配置文件");
		expect(screen.getByTestId("group-title").closest("[data-group-status]")?.getAttribute("data-group-status")).toBe(
			"running",
		);
	});

	it("没有工具阶段时优先展示 agent 写的 description", () => {
		renderSegment(stage([tool("grep", { args: { description: "定位消息分组逻辑" } })]));

		expect(screen.getByTestId("group-title").textContent).toBe("定位消息分组逻辑");
	});

	it("没有工具阶段和 description 时回退到语义化工具名", () => {
		renderSegment(stage([tool("read")]));

		expect(screen.getByTestId("group-title").textContent).toBe("工具 read");
	});

	it("没有 pending 工具而在思考时，标题只说「正在思考」，不滚动展示思考内容", () => {
		renderSegment(stage([tool("read", { status: "success" }), thinking("先核对现有行为")]));

		expect(screen.getByTestId("group-title").textContent).toBe("正在思考");
	});

	it("并行调用时展示最近的仍在执行的工具", () => {
		renderSegment(
			stage([
				tool("read", { toolCallId: "read-1", args: { description: "读取配置" } }),
				tool("grep", { toolCallId: "grep-1", status: "success", args: { description: "搜索入口" } }),
			]),
		);

		expect(screen.getByTestId("group-title").textContent).toBe("读取配置");
	});

	it("阶段完成后恢复稳定 summary，不再展示实时活动", () => {
		renderSegment(
			stage([tool("read", { status: "success", currentPhase: "不应继续展示" })], {
				closed: true,
				summary: "已核对项目结构",
			}),
		);

		expect(screen.getByTestId("group-title").textContent).toBe("已核对项目结构");
		expect(screen.getByTestId("group-title").closest("[data-group-status]")?.getAttribute("data-group-status")).toBe(
			"done",
		);
	});

	it("非当前阶段保持 agent 的阶段标题", () => {
		renderSegment(stage([tool("read", { currentPhase: "不应覆盖旧阶段" })]), false);

		expect(screen.getByTestId("group-title").textContent).toBe("核对项目");
	});

	it("没有阶段标题时，跑完的步骤只说用了多久；单独一次调用也一样，不足一秒按一秒", () => {
		const ran = (requestedAt: number, startedAt: number) => ({
			status: "success" as const,
			requestedAt,
			startedAt,
			durationMs: 10,
		});
		const view = (segment: WorkSegment) => (
			<Provider store={createStore()}>
				<WorkSegmentRenderer segment={segment} />
			</Provider>
		);
		const title = () => screen.getByTestId("group-title").textContent;
		const { rerender } = render(view({ type: "tool_group", blocks: [tool("bash", ran(0, 200))] }));
		expect(title()).toBe("工作了1秒");

		rerender(view({ type: "tool_group", blocks: [tool("bash", ran(0, 200)), tool("read", ran(300, 5_990))] }));
		expect(title()).toBe("工作了6秒");

		rerender(view({ type: "tool_group", blocks: [thinking("想"), tool("bash", { status: "success" })] }));
		expect(title()).toBe("工作过程");
	});

	it("分组时单独拿出来的插件卡片直接显示，不收进「工作了几秒」", () => {
		const card = tool("plugin_card", { status: "success", requestedAt: 0, startedAt: 10, durationMs: 10 });
		const segments = groupBlocksForWork([tool("bash", { status: "success" }), card], new Set(["plugin_card"]));
		render(
			<Provider store={createStore()}>
				{segments.map((segment) => (
					<WorkSegmentRenderer key={workSegmentKey(segment)} segment={segment} />
				))}
			</Provider>,
		);
		const shown = screen.getAllByTestId("tool-details").find((view) => view.dataset.tool === "plugin_card");
		expect(shown?.closest("[data-group-status]")).toBeNull();
		expect(shown?.dataset.embedded).toBe("no");
		expect(screen.getAllByTestId("group-title")).toHaveLength(1);
	});

	it("阶段行展开时直接出结果体，不再套一层技术头", () => {
		renderSegment(stage([tool("read", { status: "success" })]), false);

		expect(screen.getByTestId("tool-details").getAttribute("data-embedded")).toBe("yes");
	});

	it("codemode 归入阶段组后直接渲染入口卡，不套通用工具行", () => {
		renderSegment(stage([tool("read", { status: "success" }), tool("codemode", { status: "success" })]), false);

		const details = screen.getAllByTestId("tool-details");
		const read = details.find((element) => element.getAttribute("data-tool") === "read");
		const codemode = details.find((element) => element.getAttribute("data-tool") === "codemode");
		expect(read?.closest("[data-testid='stage-row']")).not.toBeNull();
		expect(codemode?.closest("[data-testid='stage-row']")).toBeNull();
	});

	const thinkingRow = () => screen.getByRole("button", { name: /思考/ });

	it("思考像普通工具调用：进行中是一行收起的条，点开才看正文，结束后保持展开", () => {
		const store = createStore();
		const view = (text: string, live: boolean) => (
			<Provider store={store}>
				<WorkSegmentRenderer
					segment={{ type: "single", block: { type: "thinking", id: "thinking-row", text } }}
					isLiveActivity={live}
					liveThinkingId={live ? "thinking-row" : null}
				/>
			</Provider>
		);
		const { rerender } = render(view("核对公共协议", true));
		expect(thinkingRow().textContent).toBe("正在思考");
		expect(thinkingRow().getAttribute("aria-expanded")).toBe("false");
		expect(screen.queryByText("核对公共协议")).toBeNull();

		fireEvent.click(thinkingRow());
		rerender(view("核对公共协议，没有问题", true));
		expect(screen.getByText("核对公共协议，没有问题")).toBeTruthy();

		rerender(view("核对公共协议，没有问题", false));
		expect(thinkingRow().textContent).toBe("思考");
		expect(thinkingRow().getAttribute("aria-expanded")).toBe("true");
	});

	it("阶段组内的思考与工具行同列，只有正在进行的那条说「正在思考」", () => {
		render(
			<Provider store={createStore()}>
				<WorkSegmentRenderer
					segment={stage([
						{ type: "thinking", id: "done", text: "已核对" },
						tool("read", { status: "success" }),
						{ type: "thinking", id: "live", text: "继续核对" },
					])}
					isLiveActivity
					liveThinkingId="live"
				/>
			</Provider>,
		);

		expect(screen.getAllByRole("button").map((row) => row.textContent)).toEqual(["思考", "正在思考"]);
	});
});

vi.mock("@vetta-org/theme-ui/chat/MessageBlockSegmentsView", () => import("@vetta-org/theme-ui/chat/ProgressGroupView"));
