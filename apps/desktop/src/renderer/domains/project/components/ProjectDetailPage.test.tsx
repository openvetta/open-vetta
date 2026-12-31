// @vitest-environment jsdom
import { pageHeaderImmersiveAtom, pageHeaderRightSlotAtom } from "@shared/store/atoms";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getDefaultStore, useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectDetailPage } from "./ProjectDetailPage";

const performed = vi.hoisted((): string[] => []);
const headerActions = vi.hoisted(() => ({
	activityOpen: true,
	exportable: true,
	labels: {
		closeActivityPanel: "Close panel",
		exportTitle: "Export",
		newSession: "New session",
		openActivityPanel: "Open panel",
		showInFolderTitle: "Folder",
	},
	onExport: () => {},
	onNewSession: () => performed.push("new session"),
	onShowInFolder: () => {},
	onToggleActivity: () => performed.push("toggle panel"),
}));

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => () => {},
	useParams: () => ({ cwd: "%2Fproject" }),
}));
vi.mock("@shared/app-shell/session-open-context", () => ({ useOpenProjectSession: () => vi.fn() }));
vi.mock("@shared/workspace/active-session-runtime", () => ({ useActiveSessionRuntimeIds: () => [] }));
vi.mock("@domains/activity-panel/components/ActivityPanel", () => ({ ActivityPanel: () => <aside /> }));
vi.mock("./BatchQueueStatus", () => ({ BatchQueueStatus: () => null }));
vi.mock("./ProjectWorktreesSection", () => ({ ProjectWorktreesSection: () => null }));
vi.mock("./orphan-remote/OrphanRemoteProjectGuard", () => ({
	OrphanRemoteProjectGuard: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../hooks/useProjectDetailPageModel", () => ({
	useProjectDetailPageModel: () => ({
		headerActions,
		decodedCwd: "/project",
		cwd: "/project",
		displayName: "Project",
		labels: {},
		content: "",
		activeDocument: "AGENTS.md",
		recentSessions: [],
		automations: [],
		sessionCountLabel: "0 sessions",
		textareaRef: { current: null },
	}),
}));

vi.stubGlobal(
	"ResizeObserver",
	class {
		observe() {}
		disconnect() {}
	},
);

function HeaderProbe(): JSX.Element {
	return <header data-testid="app-header">{useAtomValue(pageHeaderRightSlotAtom)}</header>;
}

afterEach(cleanup);

it("puts the actions in the app header above the activity panel, and gives the header back on leave", async () => {
	render(<HeaderProbe />);
	const page = render(<ProjectDetailPage />);
	const store = getDefaultStore();
	expect(store.get(pageHeaderImmersiveAtom)).toBe(true);

	const header = within(screen.getByTestId("app-header"));
	await userEvent.click(header.getByRole("button", { name: "New session" }));
	await userEvent.click(header.getByRole("button", { name: "Close panel" }));
	expect(performed).toEqual(["new session", "toggle panel"]);
	// 页面主栏里不再有第二份。
	expect(within(page.container).queryByRole("button", { name: "New session" })).toBeNull();

	page.unmount();
	expect(store.get(pageHeaderRightSlotAtom)).toBeNull();
	expect(store.get(pageHeaderImmersiveAtom)).toBe(false);
});
