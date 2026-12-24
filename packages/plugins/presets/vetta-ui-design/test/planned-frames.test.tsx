/**
 * 待画画板：画布先摆出 agent 报上的页面清单，写出一屏换掉一块。
 */
import type { PluginFsApi } from "@vetta-org/plugin-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vetta-org/plugin-sdk", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

import {
	type CanvasController,
	clearFrameActivity,
	type FrameActivity,
	notifyAgentToolStart,
	onFrameActivity,
	setCanvasController,
} from "../src/canvas/design-runtime";
import { PlannedFrames } from "../src/canvas/PlannedFrames";
import {
	framePlanOf,
	parsePlannedFrames,
	planFrames,
	plannedActivity,
	remainingPlanned,
	resetPlannedFramesForTest,
	settlePlannedFrames,
} from "../src/canvas/planned-frames";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DIR = "/w/shop.vetd";
const plan = {
	sessionId: "s1",
	size: { width: 390, height: 844 },
	frames: parsePlannedFrames(["home: 首页", "cart：购物车", "me"], "shop"),
};
const ids = (frames: readonly { id: string }[]): string[] => frames.map((frame) => frame.id);

beforeEach(() => planFrames(DIR, plan));
afterEach(() => {
	resetPlannedFramesForTest();
	clearFrameActivity();
	setCanvasController(null);
});

describe("清单解析", () => {
	it("认 id 和标题；自由文字整句当标题；重复的只留一个", () => {
		expect(plan.frames).toEqual([
			{ id: "home", title: "首页" },
			{ id: "cart", title: "购物车" },
			{ id: "me", title: "me" },
		]);
		const loose = parsePlannedFrames(["Order history with filters", "home", "home", "", 3], "x");
		expect(loose.map((frame) => frame.title)).toEqual(["Order history with filters", "home"]);
	});

	it("没给清单就是一块以设计名为题的画板", () => {
		expect(parsePlannedFrames(undefined, "site").map((frame) => frame.title)).toEqual(["site"]);
	});
});

describe("写出一屏换掉一块", () => {
	it("按 id 对上，写的先后不影响", () => {
		expect(ids(remainingPlanned(plan, ["cart"]))).toEqual(["home", "me"]);
		expect(remainingPlanned(plan, ["home", "cart", "me"])).toEqual([]);
	});

	it("换了 id 落盘的 frame 顶掉最前面一块，不会多出空位", () => {
		expect(ids(remainingPlanned(plan, ["index"]))).toEqual(["cart", "me"]);
		expect(ids(remainingPlanned(plan, ["index", "cart", "me"]))).toEqual([]);
	});

	it("正在写清单外的 frame 时，动效落在最前面的空闲画板上", () => {
		const activity = new Map<string, FrameActivity>([
			["home", "creating"],
			["checkout", "creating"],
		]);
		const states = plannedActivity(remainingPlanned(plan, []), [], activity);
		expect([...states]).toEqual([
			["home", "creating"],
			["cart", "creating"],
		]);
	});
});

it("还没有 frame 时写公共组件会点亮全部待画画板，读文件不会", () => {
	setCanvasController({ session: { dirPath: DIR, manifest: { frames: [] } } } as unknown as CanvasController);
	let seen: ReadonlyMap<string, FrameActivity> = new Map();
	const stop = onFrameActivity((next) => {
		seen = new Map(next);
	});
	notifyAgentToolStart("c1", "read", { file_path: `${DIR}/theme.css` });
	expect(seen.size).toBe(0);
	notifyAgentToolStart("c2", "write", { file_path: `${DIR}/components/NavBar.tsx` });
	expect([...seen.keys()]).toEqual(["home", "cart", "me"]);
	stop();
});

describe("回合结束", () => {
	const fsWith = (...names: string[]) =>
		({ readDir: async () => names.map((name) => ({ name, path: name, isDirectory: false })) }) as unknown as PluginFsApi;

	it("一屏都没画：多半在等用户选方向，留着", async () => {
		await settlePlannedFrames(fsWith("_layout.tsx"), "s1");
		expect(framePlanOf(DIR)).not.toBeNull();
	});

	it("已经动笔：没画到的撤掉；别的会话结束不影响它", async () => {
		await settlePlannedFrames(fsWith("home.tsx"), "other");
		expect(framePlanOf(DIR)).not.toBeNull();
		await settlePlannedFrames(fsWith("home.tsx"), "s1");
		expect(framePlanOf(DIR)).toBeNull();
	});
});

it("从落位点起依次向右排，标出待绘制与创作中", () => {
	const host = document.createElement("div");
	const root = createRoot(host);
	act(() =>
		root.render(
			<PlannedFrames
				frames={remainingPlanned(plan, ["home"])}
				activity={new Map([["cart", "creating"]])}
				size={plan.size}
				origin={{ x: 470, y: 0 }}
				gap={80}
			/>,
		),
	);
	const boards = [...host.querySelectorAll<HTMLElement>("[data-vetd-planned-frame]")];
	expect(boards.map((board) => board.style.left)).toEqual(["470px", "940px"]);
	expect(boards[0]?.textContent).toContain("购物车");
	expect(boards[0]?.textContent).toContain("canvas.frame.creating");
	expect(boards[1]?.textContent).toContain("canvas.frame.planned");
	act(() => root.unmount());
});
