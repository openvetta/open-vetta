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

describe("SwarmBoardView members", () => {
	const members = () => [...host.querySelectorAll<HTMLElement>("[data-member-strip] [role=listitem]")];

	it("puts the queen first, then live workers in dispatch order, then retired ones, and keeps that order as states change", () => {
		const model = prototypeSwarm();
		render(model);
		expect(members()[0]?.dataset.member).toBe("coordinator");
		expect(rowNames()).toEqual(["frontend", "api", "parser", "docs", "verifier", "migrate", "scout"]);
		render({
			...model,
			workers: model.workers.map((worker) =>
				worker.id === "verifier" ? { ...worker, status: { kind: "working" as const } } : worker,
			),
		});
		expect(rowNames()).toEqual(["frontend", "api", "parser", "docs", "verifier", "migrate", "scout"]);
	});

	it("shows each member's state under its name and the detail in its description", () => {
		render(prototypeSwarm());
		expect(members()[0]?.querySelector("[data-status-text]")?.textContent).toBe("Standing by");
		const api = rows().find((row) => row.dataset.worker === "api")!;
		expect(api.querySelector("[data-status-text]")?.textContent).toBe("Waiting");
		expect(api.querySelector("[role=img]")?.getAttribute("aria-label")).toBe("@api, Waiting: claude -p · 12 min");
		const migrate = rows().find((row) => row.dataset.worker === "migrate")!;
		expect(migrate.getAttribute("title")).toBe("@migrate, Blocked: Sync conflict · 2 files");
		expect(rows().find((row) => row.dataset.worker === "scout")?.dataset.state).toBe("retired");
	});

	it("shows every live member as paused while the swarm is paused", () => {
		render(prototypeSwarm({ paused: true }));
		expect(members()[0]?.dataset.state).toBe("paused");
		for (const row of rows().filter((row) => row.dataset.worker !== "scout")) {
			expect(row.dataset.state).toBe("paused");
			expect(row.querySelector("[data-status-text]")?.textContent).toBe("Paused");
			expect(row.querySelector("[data-badge]")?.getAttribute("data-badge")).toBe("paused");
		}
	});

	it("opens a worker's record from its avatar", () => {
		const opened: string[] = [];
		render(prototypeSwarm(), (id) => opened.push(id));
		act(() => rows()[0]!.click());
		expect(opened).toEqual(["frontend"]);
	});

	it("scrolls the row sideways with the wheel, and lets the wheel through once it reaches the end", () => {
		render(prototypeSwarm());
		const strip = host.querySelector<HTMLElement>("[data-member-strip]")!;
		Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 600 });
		Object.defineProperty(strip, "clientWidth", { configurable: true, value: 300 });
		const wheel = (deltaY: number) => {
			const event = new WheelEvent("wheel", { deltaY, cancelable: true });
			strip.dispatchEvent(event);
			return event.defaultPrevented;
		};
		expect(wheel(120)).toBe(true);
		expect(strip.scrollLeft).toBe(120);
		expect(wheel(1000)).toBe(true);
		expect(strip.scrollLeft).toBe(300);
		expect(wheel(50)).toBe(false);
		expect(strip.scrollLeft).toBe(300);
	});
});

describe("SwarmBoardView posts", () => {
	it("shows each post as a bubble with its intent and mentions, and system posts as notices without an avatar", () => {
		render(prototypeSwarm());
		const post = host.querySelector('[data-post="41"]')!;
		expect(post.querySelector("[data-post-author]")?.textContent).toBe("Queen");
		expect(post.querySelector("[data-bubble] [data-intent]")?.textContent).toBe("Asked");
		expect([...post.querySelectorAll("[data-mention]")].map((mention) => mention.textContent)).toEqual([
			"@frontend",
			"@api",
			"@parser",
			"@docs",
			"@migrate",
			"@scout",
		]);
		expect(host.querySelector('[data-post="42"] [data-mention]')?.textContent).toBe("@Queen");
		expect(host.querySelector('[data-post="42"] [data-intent]')?.textContent).toBe("Replied");
		expect(host.querySelector('[data-post="44"] [data-intent]')?.textContent).toBe("FYI");
		const system = host.querySelector('[data-post="43"]')!;
		expect(system.hasAttribute("data-system")).toBe(true);
		expect(system.querySelector(".pixel-bee")).toBeNull();
		expect(system.textContent).toBe("@scout retired");
		// The user's direct message to a worker shows as a fact on the board, never as the user's own post.
		const directive = host.querySelector('[data-post="45"]')!;
		expect(directive.hasAttribute("data-system")).toBe(true);
		expect(directive.textContent).toBe("You told @migrate: keep the old column");
	});

	it("names a member once for consecutive posts", () => {
		render(
			prototypeSwarm({
				posts: [
					{ kind: "message", seq: 1, from: "api", to: ["coordinator"], intent: "inform", text: "starting" },
					{ kind: "message", seq: 2, from: "api", to: ["coordinator"], intent: "reply", text: "done" },
					{ kind: "message", seq: 3, from: "docs", to: ["api"], intent: "question", text: "which field?" },
				],
			}),
		);
		const authors = (seq: number) => host.querySelector(`[data-post="${seq}"] [data-post-author]`)?.textContent ?? null;
		expect([authors(1), authors(2), authors(3)]).toEqual(["@api", null, "@docs"]);
	});

	it("marks a question as waiting until its target starts on it, on the latest such question only", () => {
		const posts: SwarmPostView[] = [
			{ kind: "message", seq: 1, from: "coordinator", to: ["api", "docs"], intent: "question", text: "first ask" },
			{ kind: "message", seq: 2, from: "coordinator", to: ["api"], intent: "question", text: "asked again" },
		];
		render(prototypeSwarm({ posts, callouts: [{ from: "coordinator", to: "api", intent: "question" }] }));
		expect(host.querySelector('[data-post="1"] [data-awaiting]')).toBeNull();
		expect(host.querySelector('[data-post="2"] [data-awaiting]')?.textContent).toBe("Waiting on @api");
		render(prototypeSwarm({ posts, callouts: [] }));
		expect(host.querySelector("[data-awaiting]")).toBeNull();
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
	it("lists every worker as retired, in dispatch order", () => {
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
});
