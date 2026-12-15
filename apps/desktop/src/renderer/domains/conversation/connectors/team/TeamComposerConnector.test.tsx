// @vitest-environment jsdom

import { pendingQuestionsAtom, pluginConversationOverrideAtom } from "@shared/store/atoms";
import { act, render } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposerDraftSource, PluginComposerActionsProps } from "../../components/input-bar/PluginComposerActions";
import type { InputBarModel } from "../../components/input-bar/types";
import type { TeamChatActions, TeamChatViewModel } from "./teamChatModel";
import { TeamComposerConnector } from "./TeamComposerConnector";

const captured = vi.hoisted(() => ({
	model: undefined as InputBarModel | undefined,
	insertMemberToken: vi.fn(),
	removeMemberToken: vi.fn(),
	replaceInputSegments: vi.fn(),
	/** 编辑器收到的操作顺序：写回后要把焦点还给输入框，用户才能接着改。 */
	editorOps: [] as string[],
	composer: undefined as PluginComposerActionsProps | undefined,
}));

Object.defineProperty(window, "vetta", {
	configurable: true,
	value: {
		config: { get: vi.fn(async () => ({})) },
	},
});

vi.mock("../../components/InputBar", () => ({
	InputBar: ({ model, children }: { model: InputBarModel; children: ReactNode }) => {
		captured.model = model;
		return <div data-testid="input-bar">{children}</div>;
	},
}));

// 工具栏与模型选择器有自己的测试；这里只看团队输入框交给插件按钮槽的是什么。
vi.mock("../../components/input-bar/InputBarToolbarActions", () => ({
	InputBarToolbar: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("./TeamModelSelector", () => ({ TeamModelSelector: () => null }));
vi.mock("../../components/input-bar/PluginComposerActions", () => ({
	PluginComposerActions: (props: PluginComposerActionsProps) => {
		captured.composer = props;
		return null;
	},
}));

vi.mock("../../components/input-bar/editor/inputEditorHandle", async () => ({
	...(await vi.importActual<typeof import("../../components/input-bar/editor/inputEditorHandle")>(
		"../../components/input-bar/editor/inputEditorHandle",
	)),
	insertMemberToken: captured.insertMemberToken,
	removeMemberToken: captured.removeMemberToken,
	replaceInputSegments: (...args: unknown[]) => {
		captured.editorOps.push("replace");
		return captured.replaceInputSegments(...args);
	},
	focusInputEditor: () => {
		captured.editorOps.push("focus");
	},
}));

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

beforeEach(() => {
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: { config: { get: vi.fn(async () => ({})) } },
	});
});

function actions(): TeamChatActions {
	return {
		setDraft: vi.fn(),
		selectFiles: vi.fn(async () => undefined),
		selectImages: vi.fn(async () => undefined),
		removeAttachment: vi.fn(),
		addAttachments: vi.fn(),
		send: vi.fn(async () => undefined),
		abort: vi.fn(async () => undefined),
		createSession: vi.fn(async () => undefined),
		openSession: vi.fn(async () => undefined),
		selectModel: vi.fn(async () => undefined),
		selectReasoning: vi.fn(async () => undefined),
		setExecutionMode: vi.fn(async () => undefined),
	};
}

function model(overrides: Partial<TeamChatViewModel> = {}): TeamChatViewModel {
	return {
		teamId: "team-1",
		feedKey: "session-1",
		title: "Team",
		status: "ready",
		draft: "Ship it",
		history: ["Previous"],
		attachments: [{ path: "C:/workspace/brief.md", name: "brief.md", kind: "file" }],
		members: [
			{ id: "member-1", kind: "agent", name: "Research", handle: "research", blueprintId: "researcher", selected: false, status: "working" },
			{ id: "member-2", kind: "agent", name: "Build", handle: "build", blueprintId: "builder", selected: false, status: "idle" },
			{ id: "member-3", kind: "agent", name: "", handle: "custom", blueprintId: "custom", selected: false, status: "idle" },
		],
		leaderMemberId: "member-1",
		feedItems: [],
		editorEnabled: true,
		canSend: true,
		workspace: { id: "team:1", cwd: "C:/workspace", runtimeIds: [] },
		projectCwd: "C:/workspace",
		pluginScenario: "conversation",
		activeSessionId: "session-1",
		sessions: [{ id: "session-1", label: "Conversation 1" }],
		sessionActionsDisabled: false,
		modelKey: "openai/gpt-5",
		reasoning: "high",
		labels: {
			leaderRoute: "Leader",
			memberRoleFallback: "Member",
			placeholder: "Ask the team",
			attachFile: "Add file",
			attachImage: "Add image",
		},
		runtimeSessionIds: ["runtime-1"],
		executionMode: "full-access",
		contextUsage: { percent: 20, contextTokens: 20, contextWindow: 100 },
		isCompacting: false,
		...overrides,
	};
}

describe("TeamComposerConnector", () => {
	it("composes Team state and commands with the existing InputBar contract", () => {
		const viewActions = actions();
		render(
			<TeamComposerConnector
				model={model()}
				actions={viewActions}
				workSurface={null}
				contentWidth="message"
			/>,
		);
		const inputModel = captured.model;
		expect(inputModel).toBeDefined();
		if (!inputModel) throw new Error("InputBar model was not captured");

		expect(inputModel.editor).toMatchObject({ value: "Ship it", history: ["Previous"] });
		expect(inputModel.contentWidth).toBe("message");
		expect(inputModel.editor.persistenceId).toBe("session-1");
		expect(inputModel.commands).toBeDefined();
		expect(inputModel.commands?.onOpen).toBeTypeOf("function");
		expect(inputModel.commands?.atItems).toEqual([
			expect.objectContaining({ kind: "team-member", name: "Research", insertText: "@research " }),
			expect.objectContaining({ kind: "team-member", name: "Build", insertText: "@build " }),
		expect.objectContaining({ kind: "team-member", name: "@custom", insertText: "@custom " }),
		]);
		inputModel.commands?.onAtSelect(inputModel.commands.atItems?.[0] ?? {
			kind: "team-member",
			id: "fallback",
			name: "Fallback",
			insertText: "@fallback ",
		});
		expect(captured.insertMemberToken).toHaveBeenCalledWith(
			"member-1",
			"research",
			"Research",
			expect.any(String),
			expect.stringContaining("Leader"),
			expect.objectContaining({ replaceTrigger: true }),
		);
		expect(inputModel.speechInput).toBeDefined();
		// 头像不再按角色 id 写死：没有提供方的图时，兜底只按档案 id 稳定取一张。
		expect(inputModel.routing?.participants[0]?.avatar).toMatch(/^\.\/agent-team-avatars\/.+\.webp$/);
		expect(inputModel.routing?.participants[0]?.badgeLabel).toBe("Leader");
		expect(inputModel.routing?.participants[1]?.badgeLabel).toBe("Build");
		expect(inputModel.routing?.participants[2]?.badgeLabel).toBe("Member");
		expect(inputModel.routing?.participants[0]?.statusLabel).toBeUndefined();
		expect(inputModel.routing?.labels.trigger).toBeTypeOf("string");
		expect(inputModel.routing?.labels.selected(2)).toBeTypeOf("string");
		expect(inputModel.leadingTools[0]?.kind).toBe("execution-mode");
		expect(inputModel.trailingTools[0]?.kind).toBe("context-usage");

		act(() => {
			expect(inputModel.actions.handleEnter()).toBe(true);
			inputModel.routing?.participants[0]?.onSelect();
			inputModel.actions.removeImage("C:/workspace/brief.md");
		});

		expect(viewActions.send).toHaveBeenCalledOnce();
		expect(viewActions.send).toHaveBeenCalledWith("followUp");
		expect(captured.insertMemberToken).toHaveBeenLastCalledWith(
			"member-1",
			"research",
			"Research",
			expect.any(String),
			"@research",
		);
		expect(viewActions.removeAttachment).toHaveBeenCalledWith("C:/workspace/brief.md");
	});

	it("远程项目里拖入本机文件，先复制进会话缓存再作为附件加入", async () => {
		const stageLocalAttachments = vi.fn(async (_sessionId: string, sourcePaths: readonly string[]) =>
			sourcePaths.map((sourcePath) => ({
				sourcePath,
				status: "staged" as const,
				path: `/Users/me/.vetta/image-cache/session-1/attachments/ab12/${sourcePath.split("/").pop()}`,
				sizeBytes: 1,
			})),
		);
		const diagram = new File([new Uint8Array([1])], "diagram.png", { type: "image/png" });
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: {
				config: { get: vi.fn(async () => ({})) },
				dialog: { stageLocalAttachments },
				fs: { pathForFile: () => "/Users/me/Desktop/diagram.png" },
			},
		});
		const viewActions = actions();
		render(
			<TeamComposerConnector
				model={model({ projectCwd: "ssh://build-01/srv/app" })}
				actions={viewActions}
				workSurface={null}
			/>,
		);

		await act(async () => {
			captured.model?.dropZone.onDrop({
				dataTransfer: { types: ["Files"], files: [diagram] },
				preventDefault: vi.fn(),
				stopPropagation: vi.fn(),
			} as unknown as Parameters<InputBarModel["dropZone"]["onDrop"]>[0]);
		});

		expect(stageLocalAttachments.mock.calls).toEqual([["session-1", ["/Users/me/Desktop/diagram.png"]]]);
		expect(vi.mocked(viewActions.addAttachments).mock.calls).toEqual([
			[
				[
					{
						path: "/Users/me/.vetta/image-cache/session-1/attachments/ab12/diagram.png",
						name: "diagram.png",
						kind: "image",
					},
				],
			],
		]);
	});

	it("maps Ctrl+Enter to steer while keeping Enter as followUp", () => {
		const viewActions = actions();
		render(<TeamComposerConnector model={model()} actions={viewActions} workSurface={null} />);
		const inputModel = captured.model;
		if (!inputModel) throw new Error("InputBar model was not captured");
		act(() => {
			inputModel.actions.handleEnter(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true }));
		});
		expect(viewActions.send).toHaveBeenCalledWith("steer");
	});

	it("does not submit the same Ctrl+Enter KeyboardEvent twice", () => {
		const viewActions = actions();
		render(<TeamComposerConnector model={model()} actions={viewActions} workSurface={null} />);
		const inputModel = captured.model;
		if (!inputModel) throw new Error("InputBar model was not captured");
		const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true });
		act(() => {
			inputModel.actions.handleEnter(event);
			inputModel.actions.handleEnter(event);
		});
		expect(viewActions.send).toHaveBeenCalledOnce();
		expect(viewActions.send).toHaveBeenCalledWith("steer");
	});

	it("surfaces a pending ask_user_question owned by one of the team member runtimes", () => {
		const store = createStore();
		store.set(pendingQuestionsAtom, {
			"runtime-1": {
				requestId: "question-request",
				sessionId: "runtime-1",
				questions: [
					{
						question: "Which approach?",
						header: "Approach",
						multiSelect: false,
						options: [
							{ label: "A", description: "First" },
							{ label: "B", description: "Second" },
						],
					},
				],
			},
		});
		const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
		render(<TeamComposerConnector model={model()} actions={actions()} workSurface={null} />, { wrapper });

		expect(captured.model?.pendingQuestion).toMatchObject({
			requestId: "question-request",
			sessionId: "runtime-1",
		});
	});

	it("reports command panel expansion so the page can fade the hero away", () => {
		const onExpandedChange = vi.fn();
		render(
			<TeamComposerConnector
				model={model()}
				actions={actions()}
				workSurface={null}
				onExpandedChange={onExpandedChange}
			/>,
		);

		act(() => captured.model?.commands?.onTriggerChange({ kind: "slash", query: "", length: 1 }));
		expect(onExpandedChange).toHaveBeenLastCalledWith(true);

		act(() => captured.model?.commands?.onTriggerChange(null));
		expect(onExpandedChange).toHaveBeenLastCalledWith(false);
	});

	it("projects a scoped member mention back into an editor token", () => {
		render(
			<TeamComposerConnector
				model={model({
					draft: "@research review this",
					draftMemberMentions: [
						{ participantId: "member-1", handle: "research", start: 0, end: 9 },
					],
				})}
				actions={actions()}
				workSurface={null}
			/>,
		);

		expect(captured.model?.editor.segments).toEqual([
			expect.objectContaining({ kind: "member", memberId: "member-1", handle: "research" }),
			{ kind: "text", text: " review this" },
		]);
	});

	describe("input-box plugin buttons", () => {
		/** 渲染后插件按钮槽拿到的 props；经函数读，免得 TS 把重置后的 undefined 当成定值。 */
		function composerProps(): PluginComposerActionsProps | undefined {
			return captured.composer;
		}

		function composerDraft(): ComposerDraftSource {
			const draft = composerProps()?.draft;
			if (!draft) throw new Error("team composer did not hand a draft source to the plugin slot");
			return draft;
		}

		it("reads the team draft and writes a rewrite back with the named members still routed", () => {
			captured.composer = undefined;
			captured.replaceInputSegments.mockClear();
			render(
				<TeamComposerConnector
					model={model({ draft: "@research review this", draftMemberMentions: [{ participantId: "member-1", handle: "research", start: 0, end: 9 }] })}
					actions={actions()}
					workSurface={null}
				/>,
			);
			expect(composerProps()).toMatchObject({ surface: "conversation", cwd: "C:/workspace" });
			expect(composerDraft()).toMatchObject({ hasDraft: true });
			expect(composerDraft().read()).toBe("@research review this");

			captured.editorOps.length = 0;
			composerDraft().replace("@research please review, then @build ships it. Mail me@build.com, not @builds.");
			expect(captured.editorOps).toEqual(["replace", "focus"]);
			const [segments] = captured.replaceInputSegments.mock.calls.at(-1) ?? [];
			expect(segments).toEqual([
				expect.objectContaining({ kind: "member", memberId: "member-1", handle: "research" }),
				{ kind: "text", text: " please review, then " },
				expect.objectContaining({ kind: "member", memberId: "member-2", handle: "build" }),
				{ kind: "text", text: " ships it. Mail me@build.com, not @builds." },
			]);
		});

		it("is a new-session button before the team conversation exists, and hidden while the editor is off", () => {
			captured.composer = undefined;
			const { rerender } = render(
				<TeamComposerConnector model={model({ activeSessionId: null, draft: "" })} actions={actions()} workSurface={null} />,
			);
			expect(composerProps()?.surface).toBe("new-session");
			expect(composerDraft().hasDraft).toBe(false);

			captured.composer = undefined;
			rerender(<TeamComposerConnector model={model({ editorEnabled: false })} actions={actions()} workSurface={null} />);
			expect(composerProps()).toBeUndefined();
		});

		it("hands plugins the team's own feed for reading recent messages", () => {
			const store = createStore();
			const readFeedItems = () => [];
			render(
				<Provider store={store}>
					<TeamComposerConnector model={model()} actions={actions()} workSurface={null} readFeedItems={readFeedItems} />
				</Provider>,
			);
			expect(store.get(pluginConversationOverrideAtom)).toMatchObject({ id: "session-1", readItems: readFeedItems });
		});
	});
});
