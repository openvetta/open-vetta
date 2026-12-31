// @vitest-environment jsdom

import { i18n, initI18n, loadLocaleBundle } from "@shared/i18n";
import { dismissToast, toastsAtom } from "@shared/store/toast-atoms";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useFileMoves } from "./useFileMoves";

const toasts = () => getDefaultStore().get(toastsAtom);

/** 内存里的文件夹：移动真的改变文件位置，同名时像真实后端一样拒绝。 */
function setup(initialFiles: string[]) {
	const files = new Set(initialFiles);
	const errors: string[] = [];
	const moveEntry = async (srcPath: string, destDir: string): Promise<void> => {
		const destPath = `${destDir}/${srcPath.slice(srcPath.lastIndexOf("/") + 1)}`;
		if (!files.has(srcPath)) throw new Error(`missing ${srcPath}`);
		if (files.has(destPath)) throw new Error("Error invoking remote method: FILE_EXPLORER_ENTRY_EXISTS");
		files.delete(srcPath);
		files.add(destPath);
	};
	const onError = (message: string): void => {
		errors.push(message);
	};
	const { result } = renderHook(() => useFileMoves({ moveEntry, onError }));
	return {
		errors,
		files: () => [...files].sort(),
		move: (paths: string[], dest: string) => act(() => result.current(paths, dest)),
	};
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
		const { move, files } = setup(["/p/src/a.ts", "/p/lib/b.ts"]);
		await move(["/p/src/a.ts", "/p/lib/b.ts"], "/p/docs");
		expect(files()).toEqual(["/p/docs/a.ts", "/p/docs/b.ts"]);
		expect(toasts()).toHaveLength(1);
		expect(toasts()[0]?.message).toBe("Moved 2 items to docs");

		await act(async () => toasts()[0]?.action?.onClick());
		expect(files()).toEqual(["/p/lib/b.ts", "/p/src/a.ts"]);
	});

	it("原地松手既不移动也不提示", async () => {
		const { move, files, errors } = setup(["/p/src/a.ts"]);
		await move(["/p/src/a.ts"], "/p/src");
		expect(files()).toEqual(["/p/src/a.ts"]);
		expect(errors).toEqual([]);
		expect(toasts()).toEqual([]);
	});

	it("遇到同名项时说明原因，撤销只涉及已经移动的文件", async () => {
		const { move, files, errors } = setup(["/p/src/a.ts", "/p/src/b.ts", "/p/docs/b.ts"]);
		await move(["/p/src/a.ts", "/p/src/b.ts"], "/p/docs");
		expect(errors).toEqual(["Not moved: the folder already has an item with this name"]);
		expect(files()).toEqual(["/p/docs/a.ts", "/p/docs/b.ts", "/p/src/b.ts"]);
		expect(toasts()[0]?.message).toBe("Moved a.ts to docs");

		await act(async () => toasts()[0]?.action?.onClick());
		expect(files()).toEqual(["/p/docs/b.ts", "/p/src/a.ts", "/p/src/b.ts"]);
	});
});
