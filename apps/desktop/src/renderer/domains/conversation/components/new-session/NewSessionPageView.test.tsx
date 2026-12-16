// @vitest-environment jsdom
/**
 * 分支选择器（ADR-0172）住进输入框工具栏左侧的 command 按钮右边：
 * 选项行只留模式、项目与智能体，分支不再和它们竞争宽度。
 */
import { render, screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NewSessionContextBlockModel } from "./useNewSessionContextBlock";
import type { NewSessionWorktreeModel } from "./worktree/useNewSessionWorktree";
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
	NewSessionPageLayoutView: ({ hero, inputBar }: { hero?: ReactNode; inputBar?: ReactNode }) => (
		<div>
			{hero}
			{inputBar}
		</div>
	),
}));
vi.mock("@domains/activity-panel/components/ActivityPanel", () => ({ ActivityPanel: () => null }));
vi.mock("@shared/workspace/active-session-runtime", () => ({ useActiveSessionRuntimeIds: () => [] }));
vi.mock("@shared/workspace/activity-workspace", () => ({ createActivityWorkspace: () => ({}) }));
vi.mock("./NewSessionBackground", () => ({ NewSessionBackground: () => null }));
vi.mock("./NewSessionHero", () => ({ NewSessionHero: () => null }));
vi.mock("./NewSessionContextBlock", () => ({ NewSessionContextBlock: () => null }));
vi.mock("./NewSessionOptionsRow", () => ({ NewSessionOptionsRow: () => <div data-testid="options-row" /> }));
vi.mock("./project-selector/NewSessionProjectSelector", () => ({ NewSessionProjectSelector: () => null }));
vi.mock("./useSlotWidth", () => ({ useSlotWidth: () => ({ ref: { current: null }, width: 800 }) }));
vi.mock("./worktree/NewSessionWorktreeSelector", () => ({
	NewSessionWorktreeSelector: ({ projectCwd }: { projectCwd: string }) => (
		<span data-testid="worktree-selector">{projectCwd}</span>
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
});

function renderPage(worktree: NewSessionWorktreeModel): void {
	render(
		<NewSessionPageView
			activityPanelCwd={null}
			activityPanelScenario={"conversation" as never}
			avatarAutoplay={false}
			commandPanelExpanded={false}
			commandPanelShift={false}
			cwd="/repo"
			greetingTitle="Hi"
			heroIdentity={null}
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
			targetKey={null}
			onSelectTarget={vi.fn()}
			teamComposer={{ model: null, actions: null }}
			contextBlock={{ contexts: [], renderContext: () => null } as unknown as NewSessionContextBlockModel}
			subtitle=""
			worktree={worktree}
		/>,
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
	});

	it("项目不支持 worktree 时不渲染分支选择器", () => {
		renderPage({ ...gitWorktree, projectCwd: null });

		expect(screen.queryByTestId("worktree-selector")).toBeNull();
	});
});
