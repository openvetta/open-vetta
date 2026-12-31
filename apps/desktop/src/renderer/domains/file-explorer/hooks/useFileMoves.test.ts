// @vitest-environment jsdom

import { i18n, initI18n, loadLocaleBundle } from "@shared/i18n";
import { dismissToast, toastsAtom } from "@shared/store/toast-atoms";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFileMoves } from "./useFileMoves";

const toasts = () => getDefaultStore().get(toastsAtom);

function setup(moveEntry = vi.fn(async (_src: string, _dest: string) => {})) {
	const onError = vi.fn();
	const { result } = renderHook(() => useFileMoves({ moveEntry, onError }));
	return { moveEntry, onError, move: (paths: string[], dest: string) => act(() => result.current(paths, dest)) };
}

beforeEach(async () => {
	initI18n();
	await i18n.changeLanguage("en");
	// 语言包若赶在初始化完成前加载好就不会登记，这里再登记一次。
	await loadLocaleBundle("en");
});

afterEach(() => {
	cleanup();
	for (const toast of toasts()) dismissToast(toast.id);
});

describe("useFileMoves", () => {
	it("移动后可以撤销，文件各自回到原来的文件夹", async () => {
		const { move, moveEntry } = setup();
		await move(["/p/src/a.ts", "/p/lib/b.ts"], "/p/docs");
		expect(toasts()).toHaveLength(1);
		expect(toasts()[0]?.message).toBe("Moved 2 items to docs");

		moveEntry.mockClear();
		await act(async () => toasts()[0]?.action?.onClick());
		expect(moveEntry.mock.calls).toEqual([
			["/p/docs/a.ts", "/p/src"],
			["/p/docs/b.ts", "/p/lib"],
		]);
	});

	it("原地松手既不移动也不提示", async () => {
		const { move, moveEntry } = setup();
		await move(["/p/src/a.ts"], "/p/src");
		expect(moveEntry).not.toHaveBeenCalled();
		expect(toasts()).toEqual([]);
	});

	it("遇到同名项时说明原因，撤销只涉及已经移动的文件", async () => {
		const moveEntry = vi.fn(async (src: string, _dest: string) => {
			if (src === "/p/src/b.ts") throw new Error("Error invoking remote method: FILE_EXPLORER_ENTRY_EXISTS");
		});
		const { move, onError } = setup(moveEntry);
		await move(["/p/src/a.ts", "/p/src/b.ts"], "/p/docs");
		expect(onError).toHaveBeenCalledWith("Not moved: the folder already has an item with this name");
		expect(toasts()[0]?.message).toBe("Moved a.ts to docs");
	});
});
