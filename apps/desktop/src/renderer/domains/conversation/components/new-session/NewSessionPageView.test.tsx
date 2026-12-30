// @vitest-environment jsdom
/**
 * 分支选择器（ADR-0172）住进输入框工具栏左侧的 command 按钮右边：
 * 选项行只留模式、项目与智能体，分支不再和它们竞争宽度。
 */
import { render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { standaloneActivityByScopeAtom, standaloneActivityHostAtom } from "@shared/store/standalone-activity-atoms";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NewSessionContextBlockModel } from "./useNewSessionContextBlock";
import type { NewSessionWorktreeModel } from "./worktree/useNewSessionWorktree";
import { OPTIONS_ROW_STACK_WIDTH } from "./constants";
import { NewSessionPageView } from "./NewSessionPageView";

vi.mock("motion/react", () => ({
	motion: new Proxy(
		{},
		{
			get:
				(_target, tag: string) =>
				({ children, ...rest }: { children?: ReactNode; [key: string]: unknown }) =>
					createElement(tag, domProps(rest), children),
		},
	),
	useReducedMotion: () => true,
}));

function domProps(props: Record<string, unknown>): Record<string, unknown> {
	const motionOnly = new Set(["animate", "exit", "initial", "transition", "variants"]);
	return Object.fromEntries(Object.entries(props).filter(([key]) => !motionOnly.has(key)));
}

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@vetta-org/theme-sdk", () => ({
	useThemeComponent: (_key: string, fallback: unknown) => fallback,
}));
vi.mock("@vetta-org/theme-ui/chat/NewSessionPageLayoutView", () => ({
	NewSessionPageLayoutView: ({
		dropZone,
		hero,
		inputBar,
	}: {
		dropZone: (children: ReactNode) => ReactNode;
		hero?: ReactNode;
		inputBar?: ReactNode;
	}) =>
		dropZone(
			<>
				{hero}
				{inputBar}
			</>,
		),
}));
vi.mock("@domains/activity-panel/components/ActivityPanel", () => ({ ActivityPanel: () => null }));
vi.mock("@shared/workspace/active-session-runtime", () => ({ useActiveSessionRuntimeIds: () => [] }));
vi.mock("@shared/workspace/activity-workspace", () => ({ createActivityWorkspace: () => ({}) }));
vi.mock("@shared/sponsors/SponsorWelcomeToast", () => ({ SponsorWelcomeToast: () => null }));
vi.mock("./NewSessionBackground", () => ({ NewSessionBackground: () => null }));
vi.mock("./NewSessionHero", () => ({ NewSessionHero: () => null }));
vi.mock("./NewSessionContextBlock", () => ({ NewSessionContextBlock: () => null }));
vi.mock("./NewSessionOptionsRow", () => ({ NewSessionOptionsRow: () => <div data-testid="options-row" /> }));
vi.mock("./project-selector/NewSessionProjectSelector", () => ({ NewSessionProjectSelector: () => null }));
const slot = vi.hoisted(() => ({ width: 800 }));
vi.mock("./useSlotWidth", () => ({ useSlotWidth: () => ({ ref: { current: null }, width: slot.width }) }));
vi.mock("./worktree/NewSessionWorktreeSelector", () => ({
	NewSessionWorktreeSelector: ({ projectCwd, placement }: { projectCwd: string; placement?: string }) => (
		<span data-testid="worktree-selector" data-placement={placement}>
			{projectCwd}
		</span>
	),
}));
vi.mock("../input-bar/DefaultInputBarConnector", () => ({
	DefaultInputBarConnector: ({ toolbarLeading }: { toolbarLeading?: ReactNode }) => (
		<div data-testid="input-bar">{toolbarLeading}</div>
	),
}));
vi.mock("../../connectors/team/TeamComposerConnector", () => ({ TeamComposerConnector: () => null }));

afterEach(() => {
	vi.restoreAllMocks();
	slot.width = 800;
});

function renderPage(worktree: NewSessionWorktreeModel, store = createStore()): void {
	render(
		<Provider store={store}>
		<NewSessionPageView
			activityPanelCwd={null}
			activityPanelScenario={"conversation" as never}
			avatarAutoplay={false}
			commandPanelExpanded={false}
			commandPanelShift={false}
			cwd="/repo"
			greetingTitle="Hi"
			isShort={false}
			mounted
			onAbort={async () => {}}
			onCommandPanelExpandedChange={vi.fn()}
			onSelectPendingProject={vi.fn()}
			onSelectProject={vi.fn()}
			onSend={async () => {}}
			onStartGoal={vi.fn()}
			preparingProject={false}
			projectOptions={[]}
			projectSelection={null}
			projectTakenNames={[]}
			contextBlock={{ contexts: [], renderContext: () => null } as unknown as NewSessionContextBlockModel}
			subtitle=""
			worktree={worktree}
		/>
		</Provider>,
	);
}

const gitWorktree: NewSessionWorktreeModel = {
	projectCwd: "/repo",
	choice: { kind: "project" },
	onChange: vi.fn(),
	progressLabel: null,
	prepare: async () => undefined,
};

describe("NewSessionPageView 分支选择器位置", () => {
	it("把分支选择器交给输入框工具栏，选项行里不再出现它", () => {
		renderPage(gitWorktree);

		expect(screen.getByTestId("worktree-selector").textContent).toBe("/repo");
		expect(screen.getByTestId("input-bar").contains(screen.getByTestId("worktree-selector"))).toBe(true);
		expect(screen.getByTestId("options-row").contains(screen.getByTestId("worktree-selector"))).toBe(false);
		expect(screen.getByTestId("worktree-selector").dataset.placement).toBe("toolbar");
	});

	it("窄到项目选择器挪到输入框下方时，分支选择器也离开工具栏、跟着挪下去", () => {
		slot.width = OPTIONS_ROW_STACK_WIDTH - 1;
		renderPage(gitWorktree);

		const selector = screen.getByTestId("worktree-selector");
		expect(screen.getByTestId("input-bar").contains(selector)).toBe(false);
		expect(screen.getByTestId("options-row").contains(selector)).toBe(false);
		expect(selector.dataset.placement).toBe("row");
	});

	it("项目不支持 worktree 时不渲染分支选择器", () => {
		renderPage({ ...gitWorktree, projectCwd: null });

		expect(screen.queryByTestId("worktree-selector")).toBeNull();
	});
});

describe("NewSessionPageView 独立模式", () => {
	it("切到别的标签时本页只是藏起来，输入框仍挂载", () => {
		const store = createStore();
		const scope = "new:/repo";
		store.set(standaloneActivityHostAtom, { scope, workspaceId: "/repo", tabs: [{ key: "file", label: "File" }], offBar: [] });
		store.set(standaloneActivityByScopeAtom, new Map([[scope, { enabled: true, keys: ["file" as const], active: "file" as const }]]));
		renderPage(gitWorktree, store);

		const column = screen.getByTestId("input-bar").closest("[data-new-session-column]");
		expect(column?.classList.contains("invisible")).toBe(true);
		expect(column?.hasAttribute("inert")).toBe(true);
	});
});
