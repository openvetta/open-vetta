// @vitest-environment jsdom
/**
 * 外观变更授权舞台回归测试（Issue #149）：
 * - 非会话页常驻挂载 → 收到外观变更请求 → 居中舞台弹出（而非右侧抽屉）
 * - 以请求传入的 mode/themeId 为初值，确认后正确回传且页面保持可交互、不残留 body pointer-events 锁
 */
import type { DesktopActionApprovalApi, DesktopActionApprovalRequest, DesktopActionJsonValue } from "@preload/api";
import { enqueueActionApprovalAtom } from "@shared/store/action-approval-atoms";
import { themeModeAtom, themeNameAtom } from "@shared/store/atoms";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppearancePickerApproval } from "./AppearancePickerApproval";
import { ThemeChangeApproval } from "./ThemeChangeApproval";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

interface RecordedResponse {
	approvalId: string;
	approved: boolean;
	input?: DesktopActionJsonValue;
}

function makeRequest(
	overrides: Partial<DesktopActionApprovalRequest> & Pick<DesktopActionApprovalRequest, "approvalId" | "input">,
): DesktopActionApprovalRequest {
	return {
		actionId: "appearance.theme",
		permission: "appearance.write",
		approvalPresentation: "appearance.theme-change",
		title: "确认外观变更",
		summary: "切换外观主题",
		expiresAt: Date.now() + 60_000,
		...overrides,
	};
}

function SettingsPageHarness(): JSX.Element {
	const [clicks, setClicks] = useState(0);
	return (
		<>
			<button type="button" onClick={() => setClicks((count) => count + 1)}>
				设置页按钮:{clicks}
			</button>
			<ThemeChangeApproval />
		</>
	);
}

describe("外观授权舞台", () => {
	let responses: RecordedResponse[] = [];

	beforeEach(() => {
		responses = [];
		document.body.style.pointerEvents = "";
		document.body.removeAttribute("data-scroll-locked");
		const actionApproval: Pick<DesktopActionApprovalApi, "respond"> = {
			respond: async (approvalId, approved, input) => {
				responses.push({ approvalId, approved, input });
				return true;
			},
		};
		(window as unknown as { vetta: { actionApproval: Pick<DesktopActionApprovalApi, "respond"> } }).vetta = {
			actionApproval,
		};
	});

	afterEach(() => {
		cleanup();
		document.body.style.pointerEvents = "";
		document.body.removeAttribute("data-scroll-locked");
	});

	it("主题变更请求以舞台弹出、以传入 themeId 为初值，确认后卸载不锁页面点击", async () => {
		const store = createStore();
		store.set(themeModeAtom, "dark");
		store.set(themeNameAtom, "default");

		render(
			<Provider store={store}>
				<SettingsPageHarness />
			</Provider>,
		);

		// 模拟常驻挂载后（如停留在设置页）才收到 appearance.theme 审批请求
		store.set(
			enqueueActionApprovalAtom,
			makeRequest({
				approvalId: "theme-req-1",
				input: { type: "set", themeId: "ocean" },
			}),
		);

		const dialog = await screen.findByRole("dialog");
		expect(dialog.getAttribute("data-slot")).toBe("dialog-stage");
		expect(document.querySelector('[data-slot="drawer-content"]')).toBeNull();

		// Esc 不会关闭舞台也不会提交拒绝
		await userEvent.keyboard("{Escape}");
		expect(screen.getByRole("dialog")).toBeTruthy();
		expect(responses).toEqual([]);

		// 点击确认后回传的是请求中指定的 ocean，而不是常驻挂载时的 default
		const confirmButton = screen.getByRole("button", { name: "appearanceApproval.confirmChange" });
		fireEvent.click(confirmButton);

		await waitFor(() => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});

		expect(responses).toEqual([
			{
				approvalId: "theme-req-1",
				approved: true,
				input: {
					type: "set",
					mode: "dark",
					themeId: "ocean",
					approvalUi: "appearance.theme-change",
				},
			},
		]);

		// 舞台卸载后 body 不残留 pointer-events 锁或滚动锁，页面按钮仍可正常交互
		expect(document.body.style.pointerEvents).not.toBe("none");
		expect(document.body.getAttribute("data-scroll-locked")).toBeNull();

		await userEvent.click(screen.getByRole("button", { name: "设置页按钮:0" }));
		expect(screen.getByRole("button", { name: "设置页按钮:1" })).toBeTruthy();
	});

	it("外观选择器请求支持按请求更新初值并允许用户切换后再确认", async () => {
		const store = createStore();
		store.set(themeModeAtom, "dark");
		store.set(themeNameAtom, "default");

		render(
			<Provider store={store}>
				<AppearancePickerApproval />
			</Provider>,
		);

		store.set(
			enqueueActionApprovalAtom,
			makeRequest({
				approvalId: "picker-req-1",
				approvalPresentation: "appearance.picker",
				input: { type: "set", mode: "light", themeId: "forest" },
			}),
		);

		const dialog = await screen.findByRole("dialog");
		expect(dialog.getAttribute("data-slot")).toBe("dialog-stage");

		// 用户把模式改为 auto 后确认
		fireEvent.click(screen.getByRole("button", { name: /themeSystem/ }));
		fireEvent.click(screen.getByRole("button", { name: "appearanceApproval.apply" }));

		await waitFor(() => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});

		expect(responses).toEqual([
			{
				approvalId: "picker-req-1",
				approved: true,
				input: {
					type: "set",
					mode: "auto",
					themeId: "forest",
					approvalUi: "appearance.picker",
				},
			},
		]);
	});
});
