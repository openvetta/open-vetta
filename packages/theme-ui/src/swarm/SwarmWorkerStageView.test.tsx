// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TEST_SWARM_LABELS as labels, worker } from "./swarm-fixtures.test-support";
import { SwarmWorkerStageView, type SwarmWorkerStageLabels } from "./SwarmWorkerStageView";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
	(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
});

const STAGE_LABELS: SwarmWorkerStageLabels = {
	eyebrow: "Worker record",
	brief: "Brief",
	noBrief: "No brief",
	model: "Model",
	workingCopy: "Working copy",
	copy: { "git-worktree": "Own git worktree", clone: "Own clone", claims: "Shared folder, write claims" },
	noCopy: "Writes nothing",
	changes: "Changes",
	noChanges: "Nothing waiting to land",
	cost: "Spent",
	openSession: "Open in session page",
	close: "Close",
};

function render(props: Partial<Parameters<typeof SwarmWorkerStageView>[0]> = {}): void {
	act(() =>
		root.render(
			<SwarmWorkerStageView
				open
				worker={worker("api", 1, { kind: "working" }, { todo: { done: 2, total: 5 }, costUsd: 0.42, unlandedFiles: 3 })}
				brief="Move the avatar field to the new API."
				model="Claude Haiku 5.5"
				copy="git-worktree"
				paused={false}
				transcript={<div>the worker's conversation</div>}
				labels={labels}
				stageLabels={STAGE_LABELS}
				onOpenSession={() => {}}
				onClose={() => {}}
				{...props}
			/>,
		),
	);
}

const text = () => document.body.textContent ?? "";

describe("SwarmWorkerStageView", () => {
	it("shows the worker's record beside what it is doing", () => {
		render();
		expect(document.querySelector("[data-swarm-worker-record]")?.textContent).toBe("the worker's conversation");
		expect(document.querySelector("[data-worker-status]")?.textContent).toBe("Working");
		expect(document.querySelector("[data-worker-brief]")?.textContent).toBe("Move the avatar field to the new API.");
		expect(document.querySelector("[role=progressbar]")?.getAttribute("aria-label")).toBe("Todo 2/5");
		expect(document.querySelector("[data-worker-model]")?.textContent).toBe("Claude Haiku 5.5");
		expect(text()).toContain("Own git worktree");
		expect(document.querySelector("[data-worker-unlanded]")?.textContent).toBe("3 files not landed");
		expect(text()).toContain("$0.42");
	});

	it("draws a retired worker retired and says nothing waits to land", () => {
		render({ worker: worker("api", 1, { kind: "retired" }, { costUsd: 0.1 }), copy: null, model: null });
		expect(document.querySelector("[data-worker-status]")?.textContent).toBe("Retired");
		expect(document.querySelector("[data-worker-unlanded]")?.textContent).toBe("Nothing waiting to land");
		expect(text()).toContain("Writes nothing");
		expect(document.querySelector("[role=progressbar]")).toBeNull();
		expect(document.querySelector("[data-worker-model]")).toBeNull();
	});

	it("reads paused while the swarm is paused, and notes a missing brief", () => {
		render({ paused: true, brief: null });
		expect(document.querySelector("[data-worker-status]")?.textContent).toBe("Paused");
		expect(document.querySelector("[data-worker-brief]")?.textContent).toBe("No brief");
	});

	it("leaves for the session page from the secondary entry, and omits it without a record file", () => {
		let opened = 0;
		render({ onOpenSession: () => opened++ });
		const entry = [...document.querySelectorAll("button")].find((b) => b.textContent === "Open in session page");
		act(() => entry?.click());
		expect(opened).toBe(1);

		render({ onOpenSession: undefined });
		expect(text()).not.toContain("Open in session page");
	});

	it("draws nothing while closed", () => {
		render({ open: false });
		expect(text()).toBe("");
	});
});
