// @vitest-environment jsdom

import { confirmDialogAtom, runningSessionPathsAtom } from "@shared/store/atoms";
import { type SessionInfo, sessionsMapAtom } from "@shared/store/project-atoms";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckoutBranchInput, ProjectWorktrees, PullRequestListing } from "@/shared/worktrees-ipc";
import { InputBarToolbarChipsProvider } from "../../input-bar/toolbar-chips-context";
import { NewSessionWorktreeSelector } from "./NewSessionWorktreeSelector";
import { PROJECT_DIRECTORY, type WorktreeChoice } from "./worktree-launch";
import { readProjectWorktreePreference } from "./worktree-preference";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) => {
			const bare = key.replace(/^(?:chat|common):/, "");
			return values ? `${bare} ${Object.values(values).join(" ")}` : bare;
		},
	}),
}));

const BASE_REPO: ProjectWorktrees = {
	toplevel: "/repo",
	currentBranch: "main",
	branches: ["main", "feature/idle", "feature/login"],
	worktrees: [
		{
			path: "/repo/.vetta/worktrees/feature-login",
			branch: "feature/login",
			managed: true,
			sessionCwd: "/repo/.vetta/worktrees/feature-login",
		},
	],
	suggestedBranch: "vetta/a1b2c3",
};

const PULLS: PullRequestListing = {
	status: "ok",
	repo: "acme/widgets",
	pulls: [{ number: 7, title: "Add X", author: "dev", headRef: "feature-x", crossRepository: false, draft: false }],
};

const asked: string[] = [];
let checkoutCalls: CheckoutBranchInput[] = [];
let currentInfo: ProjectWorktrees | null = BASE_REPO;

function mockWorktrees(
	info: ProjectWorktrees | null,
	options: {
		pulls?: PullRequestListing;
		onCheckout?: (input: CheckoutBranchInput) => Promise<{ branch: string }>;
	} = {},
): void {
	asked.length = 0;
	checkoutCalls = [];
	currentInfo = info;
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			worktrees: {
				describeProject: async (cwd: string) => {
					asked.push(cwd);
					return currentInfo;
				},
				checkoutBranch: async (input: CheckoutBranchInput) => {
					checkoutCalls.push(input);
					if (options.onCheckout) return await options.onCheckout(input);
					if (currentInfo) {
						currentInfo = {
							...currentInfo,
							currentBranch: input.branch,
							branches: currentInfo.branches.includes(input.branch)
								? currentInfo.branches
								: [input.branch, ...currentInfo.branches],
						};
					}
					return { branch: input.branch };
				},
				listPullRequests: async () => options.pulls ?? PULLS,
				onChanged: () => () => {},
			},
		},
	});
}

function Harness({
	onChange,
	initialChoice = PROJECT_DIRECTORY,
	store = createStore(),
	placement,
	withChips = false,
}: {
	readonly onChange: (choice: WorktreeChoice) => void;
	readonly initialChoice?: WorktreeChoice;
	readonly store?: ReturnType<typeof createStore>;
	readonly placement?: "toolbar" | "row";
	readonly withChips?: boolean;
}): JSX.Element {
	const [choice, setChoice] = useState<WorktreeChoice>(initialChoice);
	return (
		<Provider store={store}>
			<InputBarToolbarChipsProvider value={withChips}>
				<NewSessionWorktreeSelector
					projectCwd="/repo"
					choice={choice}
					placement={placement}
					onChange={(next) => {
						setChoice(next);
						onChange(next);
					}}
				/>
			</InputBarToolbarChipsProvider>
		</Provider>
	);
}

async function openBranchSubmenu(): Promise<void> {
	const trigger = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
	await userEvent.click(trigger);
	const branchItem = await screen.findByRole("menuitem", { name: /newSession\.worktree\.branchMenuLabel/ });
	await userEvent.click(branchItem);
	await screen.findByRole("searchbox", { name: "newSession.worktree.branchSearchPlaceholder" });
}

afterEach(() => {
	cleanup();
	localStorage.clear();
});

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

describe("the unified worktree and branch dropdown on the new session page", () => {
	it("does not appear for a project that is not a Git repository", async () => {
		mockWorktrees(null);
		const { container } = render(<Harness onChange={vi.fn()} />);
		await vi.waitFor(() => expect(asked).toEqual(["/repo"]));
		await act(async () => {});
		expect(screen.queryByRole("button", { name: "newSession.worktree.branchTriggerTitle" })).toBeNull();
		expect(container.querySelector("[data-input-bar-divider]")).toBeNull();
	});

	it("drops the toolbar divider when it sits below the input next to the project chip", async () => {
		mockWorktrees(BASE_REPO);
		render(<Harness onChange={vi.fn()} placement="row" />);

		const trigger = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		expect(trigger.textContent).toContain("main");
		expect(document.querySelector("[data-input-bar-divider]")).toBeNull();
	});

	it("leaves the toolbar trigger without a background unless active chips are attached beside it", async () => {
		mockWorktrees(BASE_REPO);
		const view = render(<Harness onChange={vi.fn()} />);

		const bare = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		expect(bare.className).not.toMatch(/\bbg-/);
		expect(bare.className).not.toMatch(/\bhover:bg-/);

		view.rerender(<Harness onChange={vi.fn()} withChips />);
		const attached = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		expect(attached.className).toContain("bg-accent/60");
		expect(attached.className).toContain("hover:bg-accent");
	});

	it("keeps the solid background when the trigger moves below the input on narrow screens", async () => {
		mockWorktrees(BASE_REPO);
		render(<Harness onChange={vi.fn()} placement="row" />);

		const trigger = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		expect(trigger.className).toContain("bg-muted");
		expect(trigger.className).toContain("hover:bg-accent");
	});

	it("toggles the worktree switch inside the dropdown without closing it and persists the preference", async () => {
		mockWorktrees(BASE_REPO);
		const onChange = vi.fn();
		render(<Harness onChange={onChange} />);

		const trigger = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		expect(document.querySelector("[data-input-bar-divider]")).not.toBeNull();
		expect(trigger.textContent).toContain("main");

		await userEvent.click(trigger);
		const toggle = await screen.findByRole("switch", { name: "newSession.worktree.switchLabel" });
		expect(toggle.getAttribute("aria-checked")).toBe("false");

		await userEvent.click(toggle);
		expect(onChange).toHaveBeenLastCalledWith({ kind: "new", branch: null, startPoint: "main" });
		expect(toggle.getAttribute("aria-checked")).toBe("true");
		expect(readProjectWorktreePreference("/repo")).toBe(true);
		// Menu remains open so the user can also pick a branch right away.
		expect(screen.getByRole("switch", { name: "newSession.worktree.switchLabel" })).toBeDefined();

		await userEvent.click(toggle);
		expect(onChange).toHaveBeenLastCalledWith(PROJECT_DIRECTORY);
		expect(toggle.getAttribute("aria-checked")).toBe("false");
		expect(readProjectWorktreePreference("/repo")).toBe(false);
	});

	it("lists local branches in a searchable submenu, marks worktree branches, and reuses an existing worktree", async () => {
		mockWorktrees(BASE_REPO);
		const onChange = vi.fn();
		render(<Harness onChange={onChange} />);

		const trigger = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		await openBranchSubmenu();

		const mainItem = screen.getByRole("menuitem", { name: /^main$/ });
		expect(mainItem.getAttribute("aria-checked")).toBe("true");
		const wtItem = screen.getByRole("menuitem", { name: /feature\/login/ });
		expect(wtItem.textContent).toContain("newSession.worktree.inWorktreeBadge");

		const search = screen.getByRole("searchbox", { name: "newSession.worktree.branchSearchPlaceholder" });
		await userEvent.type(search, "login");
		expect(screen.queryByRole("menuitem", { name: /feature\/idle/ })).toBeNull();

		await userEvent.click(screen.getByRole("menuitem", { name: /feature\/login/ }));
		expect(onChange).toHaveBeenLastCalledWith({
			kind: "existing",
			path: "/repo/.vetta/worktrees/feature-login",
			branch: "feature/login",
		});
		expect(trigger.textContent).toContain("feature/login");
	});

	it("creates a new worktree for an existing branch when the switch is on", async () => {
		mockWorktrees(BASE_REPO);
		const onChange = vi.fn();
		render(<Harness onChange={onChange} />);

		await userEvent.click(await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" }));
		await userEvent.click(await screen.findByRole("switch", { name: "newSession.worktree.switchLabel" }));
		await userEvent.click(screen.getByRole("menuitem", { name: /newSession\.worktree\.branchMenuLabel/ }));
		await userEvent.click(await screen.findByRole("menuitem", { name: /feature\/idle/ }));

		expect(onChange).toHaveBeenLastCalledWith({
			kind: "new",
			branch: "feature/idle",
			startPoint: "feature/idle",
		});
		expect(checkoutCalls).toEqual([]);
	});

	it("confirms and switches the main directory branch when the switch is off and no session runs there", async () => {
		mockWorktrees(BASE_REPO);
		const store = createStore();
		const wtSession: SessionInfo = {
			id: "s-wt",
			path: "/sessions/wt.jsonl",
			cwd: "/repo/.vetta/worktrees/feature-login",
			firstMessage: "hi",
			modifiedAt: 1,
		};
		store.set(sessionsMapAtom, new Map([["/repo", [wtSession]]]));
		store.set(runningSessionPathsAtom, new Set([wtSession.path]));

		const onChange = vi.fn();
		render(<Harness onChange={onChange} store={store} />);

		const trigger = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		await openBranchSubmenu();
		await userEvent.click(screen.getByRole("menuitem", { name: /feature\/idle/ }));

		const confirm = store.get(confirmDialogAtom);
		expect(confirm?.title).toBe("newSession.worktree.checkoutConfirmTitle feature/idle");
		expect(checkoutCalls).toEqual([]);

		await act(async () => {
			confirm?.onConfirm(false);
		});

		await vi.waitFor(() => {
			expect(checkoutCalls).toEqual([{ projectCwd: "/repo", branch: "feature/idle" }]);
			expect(trigger.textContent).toContain("feature/idle");
		});
		expect(onChange).toHaveBeenLastCalledWith(PROJECT_DIRECTORY);
	});

	it("blocks main directory branch switch when another session runs in the project directory and offers worktree", async () => {
		mockWorktrees(BASE_REPO);
		const store = createStore();
		const runningInMain: SessionInfo = {
			id: "s-main",
			path: "/sessions/main.jsonl",
			cwd: "/repo",
			firstMessage: "working",
			modifiedAt: 1,
		};
		store.set(sessionsMapAtom, new Map([["/repo", [runningInMain]]]));
		store.set(runningSessionPathsAtom, new Set([runningInMain.path]));

		const onChange = vi.fn();
		render(<Harness onChange={onChange} store={store} />);

		await openBranchSubmenu();
		await userEvent.click(screen.getByRole("menuitem", { name: /feature\/idle/ }));

		const confirm = store.get(confirmDialogAtom);
		expect(confirm?.title).toBe("newSession.worktree.checkoutBlockedTitle");
		expect(checkoutCalls).toEqual([]);

		await act(async () => {
			confirm?.onConfirm(false);
		});

		expect(checkoutCalls).toEqual([]);
		expect(onChange).toHaveBeenLastCalledWith({
			kind: "new",
			branch: "feature/idle",
			startPoint: "feature/idle",
		});
		expect(readProjectWorktreePreference("/repo")).toBe(true);
	});

	it("creates a new branch via the submenu footer: custom name, AI-named when empty, and rejects checked-out names", async () => {
		mockWorktrees(BASE_REPO);
		const onChange = vi.fn();
		render(<Harness onChange={onChange} initialChoice={{ kind: "new", branch: null, startPoint: "main" }} />);

		const trigger = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		await openBranchSubmenu();
		await userEvent.click(screen.getByRole("menuitem", { name: /newSession\.worktree\.createAndCheckoutBranch/ }));

		const nameInput = await screen.findByPlaceholderText("newSession.worktree.branchAutoPlaceholder");
		await userEvent.type(nameInput, "feature/login");
		expect(screen.getByText("newSession.worktree.branchCheckedOut")).toBeDefined();
		expect(screen.getByRole("button", { name: "newSession.worktree.confirmNew" })).toHaveProperty("disabled", true);

		await userEvent.clear(nameInput);
		await userEvent.type(nameInput, "vetta/try-redesign");
		await userEvent.click(screen.getByRole("button", { name: "newSession.worktree.confirmNew" }));
		expect(onChange).toHaveBeenLastCalledWith({ kind: "new", branch: "vetta/try-redesign", startPoint: "main" });
		expect(trigger.textContent).toContain("vetta/try-redesign");

		await openBranchSubmenu();
		await userEvent.click(screen.getByRole("menuitem", { name: /newSession\.worktree\.createAndCheckoutBranch/ }));
		const nextInput = await screen.findByPlaceholderText("newSession.worktree.branchAutoPlaceholder");
		await userEvent.clear(nextInput);
		await userEvent.click(screen.getByRole("button", { name: "newSession.worktree.confirmNew" }));
		expect(onChange).toHaveBeenLastCalledWith({ kind: "new", branch: null, startPoint: "main" });
		expect(trigger.textContent).toContain("newSession.worktree.autoBranch");
	});

	it("only creates and checks out a branch in the project directory when the worktree switch is off", async () => {
		mockWorktrees(BASE_REPO);
		const onChange = vi.fn();
		render(<Harness onChange={onChange} />);

		const trigger = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		await openBranchSubmenu();
		await userEvent.click(screen.getByRole("menuitem", { name: /newSession\.worktree\.createAndCheckoutBranch/ }));

		// With switch off, a branch name is required (never silently creates an AI-named worktree).
		const confirmBtn = screen.getByRole("button", { name: "newSession.worktree.confirmNew" });
		expect(confirmBtn).toHaveProperty("disabled", true);

		const nameInput = screen.getByPlaceholderText("newSession.worktree.branchNamePlaceholder");
		await userEvent.type(nameInput, "feat/local-only");
		expect(confirmBtn).toHaveProperty("disabled", false);
		await userEvent.click(confirmBtn);

		await vi.waitFor(() => {
			expect(checkoutCalls).toEqual([
				{ projectCwd: "/repo", branch: "feat/local-only", create: true, startPoint: "main" },
			]);
			expect(trigger.textContent).toContain("feat/local-only");
		});
		expect(onChange).toHaveBeenLastCalledWith(PROJECT_DIRECTORY);
		expect(readProjectWorktreePreference("/repo")).toBe(false);
	});

	it("checks out a pull request from the dropdown footer, or by manual PR number when listing is unavailable", async () => {
		mockWorktrees(BASE_REPO);
		const choices: WorktreeChoice[] = [];
		render(<Harness onChange={(choice) => choices.push(choice)} />);

		const trigger = await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" });
		await userEvent.click(trigger);
		await userEvent.click(
			await screen.findByRole("menuitem", { name: /newSession\.worktree\.checkoutFromPullRequest/ }),
		);
		await userEvent.click(await screen.findByText("#7 Add X"));

		expect(choices).toEqual([{ kind: "pr", number: 7, title: "Add X", branch: "feature-x" }]);
		expect(trigger.textContent).toContain("#7");

		cleanup();
		mockWorktrees(BASE_REPO, { pulls: { status: "unavailable", repo: "acme/private" } });
		const manualChoices: WorktreeChoice[] = [];
		render(<Harness onChange={(choice) => manualChoices.push(choice)} />);
		await userEvent.click(await screen.findByRole("button", { name: "newSession.worktree.branchTriggerTitle" }));
		await userEvent.click(
			await screen.findByRole("menuitem", { name: /newSession\.worktree\.checkoutFromPullRequest/ }),
		);
		expect(await screen.findByText("newSession.worktree.prUnavailable acme/private")).toBeDefined();
		await userEvent.type(screen.getByRole("textbox", { name: "newSession.worktree.prNumberPlaceholder" }), "#12");
		await userEvent.click(screen.getByRole("button", { name: "newSession.worktree.prOpenNumber" }));
		expect(manualChoices).toEqual([{ kind: "pr", number: 12, title: null, branch: null }]);
	});
});
