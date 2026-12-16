// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "jotai";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectWorktrees, PullRequestListing } from "@/shared/worktrees-ipc";
import { NewSessionWorktreeSelector } from "./NewSessionWorktreeSelector";
import { PROJECT_DIRECTORY, type WorktreeChoice } from "./worktree-launch";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) =>
			values ? `${key} ${Object.values(values).join(" ")}` : key,
	}),
}));

const REPO: ProjectWorktrees = {
	toplevel: "/repo",
	currentBranch: "main",
	branches: ["main", "feature/login"],
	worktrees: [
		{
			path: "/home/.vetta/worktrees/repo/feature-login",
			branch: "feature/login",
			managed: true,
			sessionCwd: "/home/.vetta/worktrees/repo/feature-login",
		},
	],
	suggestedBranch: "vetta/a1b2c3",
};

const asked: string[] = [];

const PULLS: PullRequestListing = {
	status: "ok",
	repo: "acme/widgets",
	pulls: [{ number: 7, title: "Add X", author: "dev", headRef: "feature-x", crossRepository: false, draft: false }],
};

function mockWorktrees(info: ProjectWorktrees | null, pulls: PullRequestListing = PULLS): void {
	asked.length = 0;
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			worktrees: {
				describeProject: async (cwd: string) => {
					asked.push(cwd);
					return info;
				},
				listPullRequests: async () => pulls,
			},
		},
	});
}

function Harness({ onChange }: { onChange: (choice: WorktreeChoice) => void }): JSX.Element {
	const [choice, setChoice] = useState<WorktreeChoice>(PROJECT_DIRECTORY);
	return (
		<Provider>
			<NewSessionWorktreeSelector
				projectCwd="/repo"
				choice={choice}
				onChange={(next) => {
					setChoice(next);
					onChange(next);
				}}
			/>
		</Provider>
	);
}

afterEach(cleanup);

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		},
	);
});

describe("the branch chip on the new session page", () => {
	it("does not appear for a project that is not a Git repository", async () => {
		mockWorktrees(null);
		const { container } = render(<Harness onChange={vi.fn()} />);
		await vi.waitFor(() => expect(asked).toEqual(["/repo"]));
		await act(async () => {});
		expect(screen.queryByRole("button", { name: "newSession.worktree.triggerTitle" })).toBeNull();
		// 分隔线也不能留下：它只应该跟分支 chip 同生共死。
		expect(container.querySelector("[data-input-bar-divider]")).toBeNull();
	});

	it("shows the project's branch and picks an existing worktree", async () => {
		mockWorktrees(REPO);
		const onChange = vi.fn();
		render(<Harness onChange={onChange} />);
		const trigger = await screen.findByRole("button", { name: "newSession.worktree.triggerTitle" });
		expect(trigger.textContent).toContain("main");
		expect(document.querySelector("[data-input-bar-divider]")).not.toBeNull();

		await userEvent.click(trigger);
		await userEvent.click(await screen.findByText("feature/login"));

		expect(onChange).toHaveBeenLastCalledWith({
			kind: "existing",
			path: "/home/.vetta/worktrees/repo/feature-login",
			branch: "feature/login",
		});
		expect(trigger.textContent).toContain("feature/login");
	});

	it("records a new worktree with the branch the user typed and the current branch as its start", async () => {
		mockWorktrees(REPO);
		const onChange = vi.fn();
		render(<Harness onChange={onChange} />);
		await userEvent.click(await screen.findByRole("button", { name: "newSession.worktree.triggerTitle" }));
		await userEvent.click(await screen.findByText("newSession.worktree.newWorktree"));

		const name = await screen.findByPlaceholderText("newSession.worktree.branchAutoPlaceholder");
		await userEvent.type(name, "vetta/try-redesign");
		await userEvent.click(screen.getByRole("button", { name: "newSession.worktree.confirmNew" }));

		expect(onChange).toHaveBeenLastCalledWith({ kind: "new", branch: "vetta/try-redesign", startPoint: "main" });
	});

	it("will not take a branch already checked out in another directory", async () => {
		mockWorktrees(REPO);
		render(<Harness onChange={vi.fn()} />);
		await userEvent.click(await screen.findByRole("button", { name: "newSession.worktree.triggerTitle" }));
		await userEvent.click(await screen.findByText("newSession.worktree.newWorktree"));

		const name = await screen.findByPlaceholderText("newSession.worktree.branchAutoPlaceholder");
		await userEvent.type(name, "feature/login");

		expect(screen.getByText("newSession.worktree.branchCheckedOut")).toBeDefined();
		expect(screen.getByRole("button", { name: "newSession.worktree.confirmNew" })).toHaveProperty("disabled", true);
	});

	it("leaves the branch name to AI when it is left empty", async () => {
		mockWorktrees(REPO);
		const choices: WorktreeChoice[] = [];
		render(<Harness onChange={(choice) => choices.push(choice)} />);
		const trigger = await screen.findByRole("button", { name: "newSession.worktree.triggerTitle" });
		await userEvent.click(trigger);
		await userEvent.click(await screen.findByText("newSession.worktree.newWorktree"));

		expect(await screen.findByText("newSession.worktree.branchAutoHint")).toBeDefined();
		await userEvent.click(screen.getByRole("button", { name: "newSession.worktree.confirmNew" }));

		expect(choices).toEqual([{ kind: "new", branch: null, startPoint: "main" }]);
		expect(trigger.textContent).toContain("newSession.worktree.autoBranch");
	});

	it("starts from a pull request picked from the list", async () => {
		mockWorktrees(REPO);
		const choices: WorktreeChoice[] = [];
		render(<Harness onChange={(choice) => choices.push(choice)} />);
		const trigger = await screen.findByRole("button", { name: "newSession.worktree.triggerTitle" });
		await userEvent.click(trigger);
		await userEvent.click(await screen.findByText("newSession.worktree.fromPullRequest"));
		await userEvent.click(await screen.findByText("#7 Add X"));

		expect(choices).toEqual([{ kind: "pr", number: 7, title: "Add X", branch: "feature-x" }]);
		expect(trigger.textContent).toContain("#7");
	});

	it("takes a pull request number when the list cannot be read", async () => {
		mockWorktrees(REPO, { status: "unavailable", repo: "acme/private" });
		const choices: WorktreeChoice[] = [];
		render(<Harness onChange={(choice) => choices.push(choice)} />);
		await userEvent.click(await screen.findByRole("button", { name: "newSession.worktree.triggerTitle" }));
		await userEvent.click(await screen.findByText("newSession.worktree.fromPullRequest"));

		expect(await screen.findByText("newSession.worktree.prUnavailable acme/private")).toBeDefined();
		await userEvent.type(screen.getByRole("textbox", { name: "newSession.worktree.prNumberPlaceholder" }), "#12");
		await userEvent.click(screen.getByRole("button", { name: "newSession.worktree.prOpenNumber" }));

		expect(choices).toEqual([{ kind: "pr", number: 12, title: null, branch: null }]);
	});
});
