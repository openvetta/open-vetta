// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SwarmBoardView } from "./SwarmBoardView";
import { TEST_SWARM_LABELS as labels, endedSwarm, prototypeSwarm } from "./swarm-fixtures.test-support";
import type { SwarmPostView, SwarmViewModel } from "./swarm-view-model";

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
	// jsdom has no layout; give the post feed a viewport so the virtual list mounts rows.
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(480);
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function render(model: SwarmViewModel, onOpenWorker: (id: string) => void = () => {}): void {
	act(() => root.render(<SwarmBoardView model={model} labels={labels} onOpenWorker={onOpenWorker} />));
}

const rows = () => [...host.querySelectorAll<HTMLElement>("[data-worker]")];
const rowNames = () => rows().map((row) => row.dataset.worker);

describe("SwarmBoardView roster", () => {
	it("orders workers by state and folds retired ones away", () => {
		render(prototypeSwarm());
		expect(rowNames()).toEqual(["frontend", "docs", "api", "migrate", "verifier", "parser"]);
		const toggle = [...host.querySelectorAll("button")].find((button) => button.textContent === "Retired (1)")!;
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		act(() => toggle.click());
		expect(rowNames().at(-1)).toBe("scout");
	});

	it("shows the state word with its detail line", () => {
		render(prototypeSwarm());
		const api = rows().find((row) => row.dataset.worker === "api")!;
		expect(api.querySelector("[data-status-text]")?.textContent).toBe("Waiting");
		expect(api.querySelector("[data-status-detail]")?.textContent).toBe("claude -p · 12 min");
		expect(api.querySelector("[role=img]")?.getAttribute("aria-label")).toBe("@api, Waiting: claude -p · 12 min");
		const migrate = rows().find((row) => row.dataset.worker === "migrate")!;
		expect(migrate.querySelector("[data-status-detail]")?.textContent).toBe("Sync conflict · 2 files");
	});

	it("shows every live worker as paused while the swarm is paused", () => {
		render(prototypeSwarm({ paused: true }));
		for (const row of rows()) {
			expect(row.dataset.state).toBe("paused");
			expect(row.querySelector("[data-status-text]")?.textContent).toBe("Paused");
			expect(row.querySelector("[data-badge]")?.getAttribute("data-badge")).toBe("paused");
		}
	});

	it("opens a worker's record from its row", () => {
		const opened: string[] = [];
		render(prototypeSwarm(), (id) => opened.push(id));
		act(() => rows()[0]!.click());
		expect(opened).toEqual(["frontend"]);
	});
});

describe("SwarmBoardView posts", () => {
	it("labels each post with its intent and shows system posts without an avatar", () => {
		render(prototypeSwarm());
		const post = host.querySelector('[data-post="41"]')!;
		expect(post.textContent).toContain("Coordinator");
		expect(post.querySelector("[data-intent]")?.textContent).toBe("Asked");
		expect(post.textContent).toContain("→ @frontend @api");
		expect(host.querySelector('[data-post="42"] [data-intent]')?.textContent).toBe("Replied");
		expect(host.querySelector('[data-post="44"] [data-intent]')?.textContent).toBe("FYI");
		const system = host.querySelector('[data-post="43"]')!;
		expect(system.hasAttribute("data-system")).toBe(true);
		expect(system.querySelector(".pixel-bee")).toBeNull();
		expect(system.textContent).toBe("#43 · @scout retired");
		// The user's direct message to a worker shows as a fact on the board, never as the user's own post.
		const directive = host.querySelector('[data-post="45"]')!;
		expect(directive.hasAttribute("data-system")).toBe(true);
		expect(directive.textContent).toBe("#45 · You told @migrate: keep the old column");
	});

	it("folds posts longer than six lines until clicked, always keeping the full text", () => {
		const text = Array.from({ length: 9 }, (_, i) => `line ${i + 1}`).join("\n");
		render(prototypeSwarm({ posts: [{ kind: "message", seq: 1, from: "api", to: ["coordinator"], intent: "reply", text }] }));
		const body = host.querySelector<HTMLElement>("[data-post-body]")!;
		expect(body.hasAttribute("data-folded")).toBe(true);
		expect(body.textContent).toBe(text);
		const more = [...host.querySelectorAll("button")].find((button) => button.textContent === "Show more")!;
		act(() => more.click());
		expect(body.hasAttribute("data-folded")).toBe(false);
	});

	it("offers a new-posts button instead of scrolling when the reader has scrolled up", () => {
		const model = prototypeSwarm();
		render(model);
		const feed = host.querySelector<HTMLElement>("[data-post-feed]")!;
		Object.defineProperty(feed, "scrollHeight", { configurable: true, value: 1000 });
		Object.defineProperty(feed, "clientHeight", { configurable: true, value: 300 });
		feed.scrollTop = 100;
		act(() => feed.dispatchEvent(new Event("scroll")));
		const more: SwarmPostView[] = [
			{ kind: "message", seq: 45, from: "api", to: ["frontend"], intent: "reply", text: "renamed to avatarUrl" },
			{ kind: "message", seq: 46, from: "docs", to: ["coordinator"], intent: "reply", text: "done" },
		];
		render({ ...model, posts: [...model.posts, ...more] });
		const button = host.querySelector<HTMLButtonElement>("[data-new-posts]")!;
		expect(button.textContent).toBe("2 new");
		act(() => button.click());
		expect(host.querySelector("[data-new-posts]")).toBeNull();
	});

	it("mounts only the visible part of a long board", () => {
		const posts: SwarmPostView[] = Array.from({ length: 500 }, (_, i) => ({
			kind: "message",
			seq: i + 1,
			from: "api",
			to: ["coordinator"],
			intent: "reply",
			text: `post ${i + 1}`,
		}));
		render(prototypeSwarm({ posts }));
		const mounted = host.querySelectorAll("[data-post]").length;
		expect(mounted).toBeGreaterThan(0);
		expect(mounted).toBeLessThan(100);
	});

	it("follows new posts without a button while the reader is at the bottom", () => {
		const model = prototypeSwarm();
		render(model);
		render({
			...model,
			posts: [...model.posts, { kind: "message", seq: 45, from: "api", to: [], intent: "inform", text: "ok" }],
		});
		expect(host.querySelector("[data-new-posts]")).toBeNull();
	});
});

describe("SwarmBoardView of a finished swarm", () => {
	it("lists every worker as retired without making the reader open the group", () => {
		render(endedSwarm());
		const rows = [...host.querySelectorAll<HTMLElement>("[data-worker]")];
		expect(rows.map((row) => row.dataset.worker)).toEqual([
			"frontend",
			"api",
			"parser",
			"docs",
			"verifier",
			"migrate",
			"scout",
		]);
		expect(rows.every((row) => row.dataset.state === "retired")).toBe(true);
	});

	it("keeps the retired group closed while the swarm runs", () => {
		render(prototypeSwarm());
		expect(host.querySelector('[data-worker="scout"]')).toBeNull();
	});
});
