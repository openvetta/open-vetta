// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type SwarmPanelMode, SwarmPanelView } from "./SwarmPanelView";
import { TEST_SWARM_LABELS as labels, endedSwarm, prototypeSwarm } from "./swarm-fixtures.test-support";
import type { SwarmViewModel } from "./swarm-view-model";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
	(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
	vi.unstubAllGlobals();
});

function render(model: SwarmViewModel, mode: SwarmPanelMode, onModeChange: (mode: SwarmPanelMode) => void = () => {}) {
	act(() =>
		root.render(
			<SwarmPanelView
				model={model}
				labels={labels}
				mode={mode}
				onModeChange={onModeChange}
				selectedId={null}
				onSelectMember={() => {}}
				onOpenMember={() => {}}
				switcher={<button type="button">Latest · 12/21 14:02</button>}
			/>,
		),
	);
}

const modeButton = (label: string) =>
	[...host.querySelectorAll<HTMLButtonElement>("[data-swarm-mode] button")].find((button) => button.textContent === label)!;

describe("SwarmPanelView header", () => {
	it("keeps only the swarm picker and the view switch on the top row, and the summary in the footer", () => {
		render(endedSwarm(), "board");
		const top = host.querySelector("[data-swarm-mode]")!.parentElement!;
		expect(top.textContent).toBe("Latest · 12/21 14:02OverviewBoardHive");
		expect(host.querySelector("[data-swarm-footer] [data-swarm-summary]")?.textContent).toBe(
			"Ended · 7 workers · $1.27",
		);
	});

	it("switches between the overview, the board and the hive with a button group that marks the current view", () => {
		const picked: SwarmPanelMode[] = [];
		render(prototypeSwarm(), "board", (mode) => picked.push(mode));
		expect(modeButton("Board").getAttribute("aria-pressed")).toBe("true");
		expect(modeButton("Hive").getAttribute("aria-pressed")).toBe("false");
		act(() => modeButton("Hive").click());
		expect(picked).toEqual(["hive"]);
	});
});
