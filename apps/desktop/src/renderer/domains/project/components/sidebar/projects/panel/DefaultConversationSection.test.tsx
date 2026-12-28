// @vitest-environment jsdom
import type { Project } from "@shared/store/atoms";
import type { SidebarConversationInfo } from "../../../../services/sidebar-conversation-projection";
import { render } from "@testing-library/react";
import type { JSX, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// 只关心 section 往会话列表交出的 cwd，其余视图与筛选器都替换成最小替身。
const sectionProps = vi.fn();
vi.mock("@vetta-org/theme-ui/project", () => ({
	DefaultConversationSectionView: (props: { list: ReactNode }): JSX.Element => {
		sectionProps(props);
		return <div>{props.list}</div>;
	},
}));
vi.mock("../../filters/DefaultConversationFilterSelect", () => ({
	DefaultConversationFilterSelect: (): JSX.Element => <div />,
}));

const listProps = vi.fn();
vi.mock("./DefaultSessionList", () => ({
	DefaultSessionList: (props: { cwd: string }): JSX.Element => {
		listProps(props);
		return <div data-testid="session-list" data-cwd={props.cwd} />;
	},
}));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "zh" } }),
}));

const { DefaultConversationSection } = await import("./DefaultConversationSection.js");

const DEFAULT_PROJECT: Project = {
	cwd: "/home/user/.vetta/desktop-app/conversation",
	name: "对话",
	isDefault: true,
} as Project;

const SESSION: SidebarConversationInfo = {
	kind: "conversation",
	id: "chat-1",
	path: `${DEFAULT_PROJECT.cwd}/a.jsonl`,
	cwd: DEFAULT_PROJECT.cwd,
	firstMessage: "hi",
	modifiedAt: 1,
};

function renderSection(): void {
	render(
		<DefaultConversationSection
			activeSessionPath=""
			defaultConversationFilter="conversation"
			onNewSession={() => {}}
			onRenameSession={() => {}}
			onSelectSession={() => {}}
			project={DEFAULT_PROJECT}
			scrollParent={null}
			sessions={[SESSION]}
			sessionsLoading={false}
		/>,
	);
}

describe("DefaultConversationSection", () => {
	beforeEach(() => listProps.mockClear());

	it("用默认项目的 cwd 打开会话", () => {
		renderSection();
		expect(listProps).toHaveBeenCalledWith(expect.objectContaining({ cwd: DEFAULT_PROJECT.cwd }));
	});
});
