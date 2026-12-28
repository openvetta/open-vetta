// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import type { SidebarNavItem } from "@vetta-org/theme-sdk/sidebar";
import { SidebarNavigation } from "@vetta-org/theme-ui/sidebar";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
	canPinMore,
	EXTENSIONS_NAV_KEY,
	moveNavKeyToRegion,
	NEW_SESSION_NAV_KEY,
	pinNavKey,
	type ResolvedSidebarNavLayout,
	unpinNavKey,
} from "./sidebar-nav-layout";

afterEach(cleanup);

const LABELS: Record<string, string> = {
	[NEW_SESSION_NAV_KEY]: "新会话",
	abilities: "能力",
	design: "设计",
	auto: "自动化",
	knowledge: "知识库",
	batch: "批量任务",
	[EXTENSIONS_NAV_KEY]: "更多选项",
};

function item(key: string): SidebarNavItem {
	const locked = key === NEW_SESSION_NAV_KEY || key === EXTENSIONS_NAV_KEY;
	return { key, label: LABELS[key], icon: "icon-x", active: false, type: "custom", locked } as unknown as SidebarNavItem;
}

const INITIAL: ResolvedSidebarNavLayout = {
	pinned: [NEW_SESSION_NAV_KEY, "abilities", "design"],
	more: ["auto", "knowledge", EXTENSIONS_NAV_KEY],
};

/** 用真实布局逻辑驱动真实菜单，走用户的完整路径：打开「更多」→ 调整 → 看结果。 */
function openMore(initial = INITIAL) {
	const opened: string[] = [];
	function Harness() {
		const [layout, setLayout] = useState(initial);
		const [open, setOpen] = useState(false);
		return (
			<SidebarNavigation
				canPinMore={canPinMore(layout)}
				indicatorBounds={null}
				items={layout.pinned.map(item)}
				moreItems={layout.more.map(item)}
				moreLabel="更多"
				moreOpen={open}
				navCustomizeLabels={{
					pinnedTitle: "自定义导航",
					moreTitle: "更多",
					pin: "置顶",
					unpin: "取消置顶",
					pinFull: "已满",
					reset: "恢复默认顺序",
				}}
				onItemClick={(clicked) => opened.push(clicked.key)}
				onMoreOpenChange={setOpen}
				onNavMove={(key, region, beforeKey) => setLayout((l) => moveNavKeyToRegion(l, key, region, beforeKey))}
				onPinNavItem={(key) => setLayout((l) => pinNavKey(l, key))}
				onResetNavLayout={() => setLayout(INITIAL)}
				onUnpinNavItem={(key) => setLayout((l) => unpinNavKey(l, key))}
				setItemRef={() => () => {}}
			/>
		);
	}
	render(<Harness />);
	// jsdom 的指针事件不带 button，用键盘打开。
	fireEvent.keyDown(screen.getByRole("button", { name: "更多" }), { key: "Enter" });
	return { opened };
}

const row = (label: string) => screen.getByRole("menuitem", { name: new RegExp(`^${label}`) });
const rowsIn = (group: string) =>
	within(screen.getByRole("group", { name: group }))
		.queryAllByRole("menuitem")
		.map((node) => Object.values(LABELS).find((label) => node.textContent === label));
const altArrow = (label: string, key: "ArrowUp" | "ArrowDown") => fireEvent.keyDown(row(label), { key, altKey: true });

/** jsdom 没有 DataTransfer，也不认 DragEvent 的坐标；布局全为 0，clientY > 0 即落在下半部。 */
function dragRow(from: string, to: string, half: "upper" | "lower") {
	const data = new Map<string, string>();
	const dataTransfer = {
		setData: (type: string, value: string) => data.set(type, value),
		getData: (type: string) => data.get(type) ?? "",
		get types() {
			return [...data.keys()];
		},
	};
	fireEvent.dragStart(row(from), { dataTransfer });
	for (const type of ["dragOver", "drop"] as const) {
		const event = createEvent[type](row(to), { dataTransfer });
		Object.defineProperty(event, "clientY", { value: half === "lower" ? 1 : 0 });
		fireEvent(row(to), event);
	}
}

describe("侧边栏「更多」菜单", () => {
	it("列出两区入口：不列锁定的新会话，保留末位的更多选项", () => {
		openMore();
		expect(rowsIn("自定义导航")).toEqual(["能力", "设计"]);
		expect(rowsIn("更多")).toEqual(["自动化", "知识库", "更多选项"]);
	});

	it("点入口即打开并关闭菜单", () => {
		const { opened } = openMore();
		fireEvent.click(row("知识库"));
		expect(opened).toEqual(["knowledge"]);
		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("拖动可在区内排序，也可跨区，菜单保持打开", () => {
		openMore();
		dragRow("自动化", "知识库", "lower");
		expect(rowsIn("更多")).toEqual(["知识库", "自动化", "更多选项"]);
		dragRow("自动化", "设计", "upper");
		expect(rowsIn("自定义导航")).toEqual(["能力", "自动化", "设计"]);
		expect(rowsIn("更多")).toEqual(["知识库", "更多选项"]);
	});

	it("Alt+方向键连续移动并保持焦点，越过边界进入另一区", () => {
		openMore();
		altArrow("能力", "ArrowDown");
		expect(rowsIn("自定义导航")).toEqual(["设计", "能力"]);
		expect(document.activeElement).toBe(row("能力"));
		altArrow("能力", "ArrowDown");
		expect(rowsIn("更多")).toEqual(["能力", "自动化", "知识库", "更多选项"]);
		expect(document.activeElement).toBe(row("能力"));
		altArrow("能力", "ArrowUp");
		expect(rowsIn("自定义导航")).toEqual(["设计", "能力"]);
	});

	it("首位不能越过新会话，末位不能越过更多选项", () => {
		openMore();
		altArrow("能力", "ArrowUp");
		altArrow("知识库", "ArrowDown");
		altArrow("更多选项", "ArrowUp");
		expect(rowsIn("自定义导航")).toEqual(["能力", "设计"]);
		expect(rowsIn("更多")).toEqual(["自动化", "知识库", "更多选项"]);
	});

	it("图钉切换置顶，不打开入口也不关闭菜单", () => {
		const { opened } = openMore();
		fireEvent.click(within(row("知识库")).getByRole("button", { name: "置顶" }));
		expect(rowsIn("自定义导航")).toEqual(["能力", "设计", "知识库"]);
		fireEvent.click(within(row("能力")).getByRole("button", { name: "取消置顶" }));
		expect(rowsIn("更多")).toEqual(["能力", "自动化", "更多选项"]);
		expect(opened).toEqual([]);
	});

	it("置顶区已满时，图钉与键盘都不能再置顶，也不会误打开入口", () => {
		const { opened } = openMore({
			pinned: [NEW_SESSION_NAV_KEY, "abilities", "design", "knowledge", "batch"],
			more: ["auto", EXTENSIONS_NAV_KEY],
		});
		fireEvent.click(within(row("自动化")).getByRole("button", { name: "置顶" }));
		altArrow("自动化", "ArrowUp");
		expect(rowsIn("更多")).toEqual(["自动化", "更多选项"]);
		expect(opened).toEqual([]);
	});

	it("恢复默认顺序后菜单保持打开", () => {
		openMore();
		altArrow("能力", "ArrowDown");
		fireEvent.click(screen.getByRole("menuitem", { name: "恢复默认顺序" }));
		expect(rowsIn("自定义导航")).toEqual(["能力", "设计"]);
		expect(screen.getByRole("menu")).toBeTruthy();
	});
});
