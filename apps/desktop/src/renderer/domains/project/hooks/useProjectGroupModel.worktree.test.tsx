// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { PropsWithChildren } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SidebarConversationInfo } from "../services/sidebar-conversation-projection";
import { useProjectGroupModel, WORKTREE_SESSION_ICON } from "./useProjectGroupModel";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "zh" } }),
}));

const PROJECT = "/work/widgets";
const noop = (): void => {};

function session(id: string, cwd: string, modifiedAt: number): SidebarConversationInfo {
	return { kind: "conversation", id, path: `/s/${id}.jsonl`, cwd, firstMessage: id, modifiedAt };
}

describe("worktree sessions in a project's sidebar group", () => {
	it("marks a session that runs in a worktree with a branch icon, and nothing else", () => {
		const store = createStore();
		const wrapper = ({ children }: PropsWithChildren): JSX.Element => <Provider store={store}>{children}</Provider>;
		const { result } = renderHook(
			() =>
				useProjectGroupModel({
					activeSessionPath: "",
					activeTeamSessionId: "",
					isExpanded: true,
					onCollapse: noop,
					onExpand: noop,
					onNavigateProject: noop,
					onNewSession: noop,
					onRenameSession: noop,
					onSelectSession: noop,
					project: { cwd: PROJECT, name: "Widgets", sessionCount: 3, type: "normal" },
					sessions: [
						session("worktree", "/home/.vetta/worktrees/widgets-1/vetta-fix-login", 4),
						session("in-repo worktree", `${PROJECT}/.vetta/worktrees/vetta-fix-signup`, 3),
						session("project", PROJECT, 2),
						session("subdir", `${PROJECT}/apps/web`, 1),
					],
				}),
			{ wrapper },
		);

		const icons = Object.fromEntries(result.current.sessionViews.map((view) => [view.label, view.iconClassName]));
		expect(icons).toEqual({
			worktree: WORKTREE_SESSION_ICON,
			"in-repo worktree": WORKTREE_SESSION_ICON,
			project: undefined,
			subdir: undefined,
		});
	});
});
