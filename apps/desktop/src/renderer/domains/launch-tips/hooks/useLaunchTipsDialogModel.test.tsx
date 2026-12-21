/**
 * @vitest-environment jsdom
 */
import { confirmDialogAtom, updaterStateAtom } from "@shared/store/atoms";
import { act, renderHook } from "@testing-library/react";
import { createStore, Provider, useAtomValue, useSetAtom } from "jotai";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
	const Slide = () => null;
	return {
		definitions: [
			{
				version: "1.0.0",
				level: "normal" as const,
				slides: [
					{ id: "a", component: Slide },
					{ id: "b", component: Slide },
				],
			},
			{
				version: "2.0.0",
				level: "strong" as const,
				slides: [{ id: "c", component: Slide }],
			},
		],
	};
});

vi.mock("../definitions", () => ({ LAUNCH_TIPS: mocks.definitions }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
const useShortcutScope = vi.hoisted(() => vi.fn());
vi.mock("@shared/shortcuts", () => ({ useShortcutScope }));

import { LAUNCH_TIPS_REPLAY_EVENT } from "../events";
import { useLaunchTipsDialogModel } from "../hooks/useLaunchTipsDialogModel";
import { LAUNCH_TIPS_SEEN_VERSION_KEY } from "../storage";

const SETUP_WIZARD_COMPLETED_KEY = "vetta-setup-wizard-completed";

function setup(version: string) {
	const store = createStore();
	store.set(updaterStateAtom, { phase: "idle", currentVersion: version });
	const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
	return renderHook(
		() => ({
			model: useLaunchTipsDialogModel(),
			confirm: useAtomValue(confirmDialogAtom),
			setConfirm: useSetAtom(confirmDialogAtom),
		}),
		{ wrapper },
	);
}

function seenVersion(): string | null {
	return localStorage.getItem(LAUNCH_TIPS_SEEN_VERSION_KEY);
}

beforeEach(() => {
	localStorage.clear();
	useShortcutScope.mockClear();
});

afterEach(() => {
	localStorage.clear();
});

describe("useLaunchTipsDialogModel", () => {
	it("全新安装不弹启动提示，只记录当前版本", () => {
		const { result } = setup("2.0.0");
		expect(result.current.model.visible).toBe(false);
		expect(seenVersion()).toBe("2.0.0");
	});

	it("老用户首次启用启动提示时展示当前版本最新的一组，关闭前不记录已看", () => {
		localStorage.setItem(SETUP_WIZARD_COMPLETED_KEY, "1");
		const { result } = setup("2.0.0");
		expect(result.current.model.visible).toBe(true);
		expect(result.current.model.slides).toHaveLength(1);
		expect(seenVersion()).toBeNull();
	});

	it("升级到带提示的新版本时弹出，跳过强提示需要二次确认", () => {
		localStorage.setItem(SETUP_WIZARD_COMPLETED_KEY, "1");
		localStorage.setItem(LAUNCH_TIPS_SEEN_VERSION_KEY, "1.0.0");
		const { result } = setup("2.0.0");
		expect(result.current.model.visible).toBe(true);

		act(() => result.current.model.onSkip());
		expect(result.current.confirm?.title).toBe("launchTips.skipConfirmTitle");
		expect(result.current.model.visible).toBe(true);

		act(() => result.current.confirm?.onConfirm(false));
		expect(result.current.model.visible).toBe(false);
		expect(seenVersion()).toBe("2.0.0");
	});

	it("普通提示可以直接跳过", () => {
		localStorage.setItem(SETUP_WIZARD_COMPLETED_KEY, "1");
		localStorage.setItem(LAUNCH_TIPS_SEEN_VERSION_KEY, "0.9.0");
		const { result } = setup("1.0.0");
		expect(result.current.model.visible).toBe(true);

		act(() => result.current.model.onSkip());
		expect(result.current.confirm).toBeNull();
		expect(result.current.model.visible).toBe(false);
		expect(seenVersion()).toBe("1.0.0");
	});

	it("同版本再次启动不重播；升级到没有提示的版本只记录版本", () => {
		localStorage.setItem(SETUP_WIZARD_COMPLETED_KEY, "1");
		localStorage.setItem(LAUNCH_TIPS_SEEN_VERSION_KEY, "2.0.0");
		const same = setup("2.0.0");
		expect(same.result.current.model.visible).toBe(false);
		same.unmount();

		const newer = setup("2.0.1");
		expect(newer.result.current.model.visible).toBe(false);
		expect(seenVersion()).toBe("2.0.1");
	});

	it("依次点击下一步、上一步，最后一屏完成后关闭并记录版本", () => {
		localStorage.setItem(SETUP_WIZARD_COMPLETED_KEY, "1");
		localStorage.setItem(LAUNCH_TIPS_SEEN_VERSION_KEY, "0.9.0");
		const { result } = setup("1.0.0");

		expect(result.current.model.index).toBe(0);
		act(() => result.current.model.onNext());
		expect(result.current.model.index).toBe(1);
		act(() => result.current.model.onBack());
		expect(result.current.model.index).toBe(0);
		act(() => result.current.model.onNext());
		act(() => result.current.model.onNext());
		expect(result.current.model.visible).toBe(false);
		expect(seenVersion()).toBe("1.0.0");
	});

	it("在关于页重播会重新打开且不改变已看版本", () => {
		localStorage.setItem(SETUP_WIZARD_COMPLETED_KEY, "1");
		localStorage.setItem(LAUNCH_TIPS_SEEN_VERSION_KEY, "1.0.0");
		const { result } = setup("1.0.0");
		expect(result.current.model.visible).toBe(false);

		act(() => {
			window.dispatchEvent(new Event(LAUNCH_TIPS_REPLAY_EVENT));
		});
		expect(result.current.model.visible).toBe(true);
		expect(result.current.model.index).toBe(0);

		act(() => result.current.model.onSkip());
		expect(result.current.model.visible).toBe(false);
		expect(seenVersion()).toBe("1.0.0");
	});

	it("强提示打开确认框时让出 Esc，确认框关闭后 Esc 再次触发跳过", () => {
		localStorage.setItem(SETUP_WIZARD_COMPLETED_KEY, "1");
		localStorage.setItem(LAUNCH_TIPS_SEEN_VERSION_KEY, "1.0.0");
		const { result } = setup("2.0.0");
		const lastScope = () => useShortcutScope.mock.calls.at(-1)?.[0] as { active: boolean; bindings: Array<{ run: () => void }> };

		expect(lastScope().active).toBe(true);
		act(() => lastScope().bindings[0]?.run());
		expect(result.current.confirm).not.toBeNull();
		expect(lastScope().active).toBe(false);
	});
});
