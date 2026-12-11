// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PageHeaderModel, WindowControlsModel } from "@vetta-org/theme-sdk/app-shell";
import { DefaultWindowControls, PageHeaderContent } from "@vetta-org/theme-ui/app-shell";
import { type HeaderActionBarLabels, HeaderActionBarView } from "@vetta-org/theme-ui/chat";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

const noop = (): void => undefined;

const labels: HeaderActionBarLabels = {
	customize: "自定义顶栏",
	moveToTop: "放到顶栏",
	topFull: "顶栏已满",
	moveToTray: "收纳",
	adjust: "调整",
	done: "完成",
	more: "更多操作",
};

function windowControlsModel(isMac: boolean, onClose = () => undefined): WindowControlsModel {
	return {
		isMac,
		isMaximized: false,
		controls: [
			{ kind: "minimize", label: "最小化", action: () => undefined },
			{ kind: "maximize", label: "最大化", action: () => undefined },
			{ kind: "close", label: "关闭", action: onClose },
		],
	};
}

function renderHeader(rightSlot: ReactNode, controls: WindowControlsModel): void {
	const model: PageHeaderModel = {
		leftSlot: null,
		path: "/",
		rightSlot,
		sidebarTriggerTitle: "展开侧边栏",
		title: "会话",
		titleBadge: null,
		titleHidden: false,
		triggerVisible: false,
	};
	render(
		<PageHeaderContent actions={{ onExpandSidebar: noop, onOverlayClose: noop, onOverlayOpen: noop }} model={model} narrow={false} windowControls={<DefaultWindowControls model={controls} />} />,
	);
}

function actionBar(top: "one" | "none" = "one"): ReactNode {
	return (
		<HeaderActionBarView
			top={
				top === "one"
					? [
							{
								key: "builtin:export",
								title: "导出",
								icon: <span aria-hidden="true" />,
								behavior: { type: "click", onClick: () => undefined },
							},
						]
					: []
			}
			tray={[]}
			maxTop={7}
			labels={labels}
			onMove={() => undefined}
			pinned={<button type="button">活动面板</button>}
		/>
	);
}

function groupOf(name: string): Element | null {
	return screen.getByRole("button", { name }).closest("[data-slot=button-group]");
}

describe("页头右上角的窗口控制器", () => {
	it("Windows / Linux 上与活动面板开关同在一个按钮组，只出现一次，且仍能点", async () => {
		// 「能点」断言用户能看到的结果：点击关闭项后，关窗动作真的被执行了一次。
		let closes = 0;
		renderHeader(actionBar(), windowControlsModel(false, () => {
			closes += 1;
		}));

		const panelGroup = groupOf("活动面板");
		expect(panelGroup).not.toBeNull();
		expect(groupOf("最小化")).toBe(panelGroup);
		expect(groupOf("关闭")).toBe(panelGroup);
		expect(screen.getAllByRole("button", { name: "关闭" })).toHaveLength(1);
		// 窗口控制器排在面板开关之后。
		const buttons = Array.from(panelGroup?.querySelectorAll("button") ?? []).map((button) => button.textContent || button.getAttribute("aria-label"));
		expect(buttons).toEqual(["活动面板", "最小化", "最大化", "关闭"]);

		await userEvent.setup().click(screen.getByRole("button", { name: "关闭" }));
		expect(closes).toBe(1);
	});

	it("左边有操作栏时标记出要画分割线", () => {
		renderHeader(actionBar("one"), windowControlsModel(false));
		expect(groupOf("活动面板")?.hasAttribute("data-header-action-divided")).toBe(true);
	});

	it("操作栏全收纳、左边没有看得见的按钮时不标分割线", () => {
		renderHeader(actionBar("none"), windowControlsModel(false));
		expect(groupOf("活动面板")?.hasAttribute("data-header-action-divided")).toBe(false);
	});

	it("页面没有操作栏时窗口控制器自成一组，与按钮组的项同尺寸", () => {
		renderHeader(<span>其他页面</span>, windowControlsModel(false));
		const group = groupOf("关闭");
		expect(group?.getAttribute("data-variant")).toBe("ghost");
		expect(screen.getByRole("button", { name: "最小化" }).getAttribute("data-slot")).toBe("button-group-item");
	});

	it("macOS 上不画窗口控制器，面板开关那一组不受影响", () => {
		renderHeader(actionBar(), windowControlsModel(true));
		expect(screen.queryByRole("button", { name: "关闭" })).toBeNull();
		const buttons = Array.from(groupOf("活动面板")?.querySelectorAll("button") ?? []);
		expect(buttons).toHaveLength(1);
	});
});
