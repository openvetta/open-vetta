// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import type { ProjectWorktrees } from "@/shared/worktrees-ipc";
import { PROJECT_DIRECTORY } from "./worktree-launch";
import {
	readProjectWorktreePreference,
	WORKTREE_PREFERENCE_STORAGE_KEY,
	writeProjectWorktreePreference,
} from "./worktree-preference";
import {
	buildBranchList,
	describeBranchTrigger,
	isPendingCustomNewBranch,
	isWorktreeEnabled,
	resolveBranchSelection,
	resolveCreateBranchSubmit,
	resolveToggleWorktree,
} from "./worktree-selector-model";

const INFO: ProjectWorktrees = {
	toplevel: "/repo",
	currentBranch: "main",
	branches: ["feature/idle", "main", "feature/in-wt", "release/v1"],
	worktrees: [
		{
			path: "/repo/.vetta/worktrees/feature-in-wt",
			branch: "feature/in-wt",
			managed: true,
			sessionCwd: "/repo/.vetta/worktrees/feature-in-wt",
		},
	],
	suggestedBranch: "vetta/abc123",
};

afterEach(() => {
	localStorage.clear();
});

describe("worktree preference persistence", () => {
	it("defaults to off on first visit and remembers per-project toggle state", () => {
		expect(readProjectWorktreePreference("/repo-a")).toBe(false);

		writeProjectWorktreePreference("/repo-a", true);
		expect(readProjectWorktreePreference("/repo-a")).toBe(true);
		expect(readProjectWorktreePreference("/repo-b")).toBe(false);

		writeProjectWorktreePreference("/repo-a", false);
		expect(readProjectWorktreePreference("/repo-a")).toBe(false);
	});

	it("falls back safely when localStorage holds corrupted data", () => {
		localStorage.setItem(WORKTREE_PREFERENCE_STORAGE_KEY, "{not-json");
		expect(readProjectWorktreePreference("/repo-a")).toBe(false);
	});
});

describe("worktree selector state & routing rules", () => {
	it("places the current branch first, annotates linked worktrees, and filters by search query", () => {
		const list = buildBranchList(INFO, PROJECT_DIRECTORY, "");
		expect(list.map((item) => item.name)).toEqual(["main", "feature/idle", "feature/in-wt", "release/v1"]);
		expect(list[0]).toMatchObject({ name: "main", isCurrent: true, selected: true, worktree: null });
		expect(list[2]).toMatchObject({
			name: "feature/in-wt",
			isCurrent: false,
			selected: false,
			worktree: INFO.worktrees[0],
		});

		const filtered = buildBranchList(INFO, PROJECT_DIRECTORY, "FEATURE/");
		expect(filtered.map((item) => item.name)).toEqual(["feature/idle", "feature/in-wt"]);
	});

	it("toggles between project directory and an AI-named worktree from current branch", () => {
		expect(isWorktreeEnabled(PROJECT_DIRECTORY)).toBe(false);
		const on = resolveToggleWorktree(INFO, true);
		expect(on).toEqual({ kind: "new", branch: null, startPoint: "main" });
		expect(isWorktreeEnabled(on)).toBe(true);
		expect(resolveToggleWorktree(INFO, false)).toEqual(PROJECT_DIRECTORY);
	});

	it("reuses a branch's existing worktree regardless of whether the switch is on or off", () => {
		const whenOff = resolveBranchSelection(INFO, PROJECT_DIRECTORY, "feature/in-wt");
		const whenOn = resolveBranchSelection(INFO, { kind: "new", branch: null, startPoint: "main" }, "feature/in-wt");

		const expected = {
			type: "set-choice",
			choice: {
				kind: "existing",
				path: "/repo/.vetta/worktrees/feature-in-wt",
				branch: "feature/in-wt",
			},
		};
		expect(whenOff).toEqual(expected);
		expect(whenOn).toEqual(expected);
	});

	it("routes switch-on branch picks to a new worktree for that branch, or AI-named off current branch", () => {
		const switchOn = { kind: "new", branch: null, startPoint: "main" } as const;
		expect(resolveBranchSelection(INFO, switchOn, "feature/idle")).toEqual({
			type: "set-choice",
			choice: { kind: "new", branch: "feature/idle", startPoint: "feature/idle" },
		});
		expect(resolveBranchSelection(INFO, switchOn, "main")).toEqual({
			type: "set-choice",
			choice: { kind: "new", branch: null, startPoint: "main" },
		});
	});

	it("routes switch-off branch picks to project directory or main checkout", () => {
		expect(resolveBranchSelection(INFO, PROJECT_DIRECTORY, "main")).toEqual({
			type: "set-choice",
			choice: PROJECT_DIRECTORY,
		});
		expect(resolveBranchSelection(INFO, PROJECT_DIRECTORY, "feature/idle")).toEqual({
			type: "checkout-in-project",
			branch: "feature/idle",
		});
	});

	it("routes create-and-checkout submissions strictly according to the outer worktree switch", () => {
		expect(resolveCreateBranchSubmit(INFO, true, { branch: "feat/new", startPoint: "main" })).toEqual({
			type: "set-choice",
			choice: { kind: "new", branch: "feat/new", startPoint: "main" },
		});
		expect(resolveCreateBranchSubmit(INFO, true, { branch: null, startPoint: "main" })).toEqual({
			type: "set-choice",
			choice: { kind: "new", branch: null, startPoint: "main" },
		});
		// Switch OFF never creates a worktree, even if branch is null.
		expect(resolveCreateBranchSubmit(INFO, false, { branch: null, startPoint: "main" })).toEqual({
			type: "noop",
		});
		expect(resolveCreateBranchSubmit(INFO, false, { branch: "feat/new", startPoint: "main" })).toEqual({
			type: "checkout-new-in-project",
			branch: "feat/new",
			startPoint: "main",
		});
		expect(resolveCreateBranchSubmit(INFO, false, { branch: "feature/idle", startPoint: "main" })).toEqual({
			type: "checkout-in-project",
			branch: "feature/idle",
		});
	});

	it("describes trigger labels cleanly for project, existing, auto-named, existing-in-new-wt, custom new, and PR", () => {
		expect(describeBranchTrigger(INFO, PROJECT_DIRECTORY, "Detached")).toEqual({
			text: "main",
			badgeKind: null,
			icon: "branch",
		});
		expect(describeBranchTrigger(INFO, { kind: "new", branch: null, startPoint: "HEAD" }, "Detached")).toEqual({
			text: "main",
			badgeKind: "auto",
			icon: "fork",
		});
		expect(
			describeBranchTrigger(INFO, { kind: "new", branch: "feature/idle", startPoint: "feature/idle" }, "Detached"),
		).toEqual({
			text: "feature/idle",
			badgeKind: null,
			icon: "fork",
		});
		expect(
			describeBranchTrigger(INFO, { kind: "new", branch: "feat/brand-new", startPoint: "main" }, "Detached"),
		).toEqual({
			text: "feat/brand-new",
			badgeKind: "new",
			icon: "fork",
		});
		expect(isPendingCustomNewBranch(INFO, { kind: "new", branch: "feat/brand-new", startPoint: "main" })).toBe(true);
		expect(isPendingCustomNewBranch(INFO, { kind: "new", branch: "feature/idle", startPoint: "feature/idle" })).toBe(
			false,
		);
		expect(
			describeBranchTrigger(INFO, { kind: "pr", number: 42, title: "Fix bug", branch: "fix-bug" }, "Detached"),
		).toEqual({
			text: "#42",
			badgeKind: null,
			icon: "pr",
		});
	});
});
