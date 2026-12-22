// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import {
	DEFAULT_ORNAMENT_ID,
	getStoredOrnamentId,
	isOrnamentId,
	ORNAMENT_CATALOG,
	ORNAMENT_STORAGE_KEY,
	setStoredOrnamentId,
	syncWinterOrnament,
	WINTER_ORNAMENT_APPLIED_KEY,
} from "./ornament";

beforeEach(() => {
	window.localStorage.clear();
});

describe("新会话页装饰件", () => {
	it("未选择和存储脏值时使用默认装饰件", () => {
		expect(getStoredOrnamentId()).toBe(DEFAULT_ORNAMENT_ID);

		window.localStorage.setItem(ORNAMENT_STORAGE_KEY, "not-an-ornament");

		expect(isOrnamentId("not-an-ornament")).toBe(false);
		expect(getStoredOrnamentId()).toBe(DEFAULT_ORNAMENT_ID);
	});

	it("从未选过装饰件的用户默认挂经典 Vivi", () => {
		expect(getStoredOrnamentId()).toBe("vivi");
	});

	it.each(["blaze", "torch", "orbit", "hand", "well"])("此前选了已移除的「%s」的用户回落到经典 Vivi", (removed) => {
		window.localStorage.setItem(ORNAMENT_STORAGE_KEY, removed);

		expect(getStoredOrnamentId()).toBe("vivi");
	});

	it.each(ORNAMENT_CATALOG)("保存并读回 $id", ({ id }) => {
		setStoredOrnamentId(id);

		expect(getStoredOrnamentId()).toBe(id);
	});
});

describe("年底一次性换上冬季 Vivi", () => {
	const december = new Date(2026, 11, 31, 23, 59, 59);
	const january = new Date(2027, 0, 1);

	it.each([null, "none", "vivi", "mario", "demo/hat"])("原先是「%s」时换成冬季 Vivi", (stored) => {
		if (stored !== null) window.localStorage.setItem(ORNAMENT_STORAGE_KEY, stored);

		syncWinterOrnament(december);

		expect(getStoredOrnamentId()).toBe("vivi-winter");
	});

	it.each(["none", "vivi-winter"] as const)("原先是「%s」的用户换掉后，再次启动不会改回来", (initial) => {
		setStoredOrnamentId(initial);
		syncWinterOrnament(december);

		setStoredOrnamentId("mario");
		syncWinterOrnament(december);

		expect(getStoredOrnamentId()).toBe("mario");
	});

	it("1 月 1 日起首次启动不再自动更换", () => {
		setStoredOrnamentId("vivi");

		syncWinterOrnament(january);

		expect(getStoredOrnamentId()).toBe("vivi");
		expect(window.localStorage.getItem(WINTER_ORNAMENT_APPLIED_KEY)).toBeNull();
	});

	it.each([
		[null, "vivi"],
		["none", "none"],
		["mario", "mario"],
		["demo/hat", "demo/hat"],
	])("到期后把没动过的用户从冬季 Vivi 恢复原样：%s → %s", (stored, restored) => {
		if (stored !== null) window.localStorage.setItem(ORNAMENT_STORAGE_KEY, stored);
		syncWinterOrnament(december);

		syncWinterOrnament(january);

		expect(getStoredOrnamentId()).toBe(restored);
	});

	it.each(["none", "vivi-winter"] as const)("自动换装后用户主动选了「%s」，到期后保留", (chosen) => {
		setStoredOrnamentId("mario");
		syncWinterOrnament(december);
		setStoredOrnamentId(chosen);

		syncWinterOrnament(january);

		expect(getStoredOrnamentId()).toBe(chosen);
	});

	it("原本就用冬季 Vivi 的用户到期后保留", () => {
		setStoredOrnamentId("vivi-winter");
		syncWinterOrnament(december);

		syncWinterOrnament(january);

		expect(getStoredOrnamentId()).toBe("vivi-winter");
	});

	it("恢复之后用户再选冬季 Vivi，不会又被换掉", () => {
		syncWinterOrnament(december);
		syncWinterOrnament(january);
		setStoredOrnamentId("vivi-winter");

		syncWinterOrnament(january);

		expect(getStoredOrnamentId()).toBe("vivi-winter");
	});
});
