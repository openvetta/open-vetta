// @vitest-environment jsdom
import { pageHeaderInfoAtom, pageHeaderRightSlotAtom, pageHeaderTitleAtom } from "@shared/store/atoms";
import { renderHook } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { expect, it } from "vitest";
import { type SettingsPageHeader, useSettingsPageHeader } from "./useSettingsPageHeader";

function wrapperFor(store: ReturnType<typeof createStore>) {
	return ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
}

it("把标题、说明与右上角操作写进页头，切页时整体替换", () => {
	const store = createStore();
	const { rerender } = renderHook((props: SettingsPageHeader) => useSettingsPageHeader(props), {
		wrapper: wrapperFor(store),
		initialProps: {
			title: "外观",
			description: "预览跟随当前外观",
			action: <button type="button">重置</button>,
		} as SettingsPageHeader,
	});

	expect(store.get(pageHeaderTitleAtom)).toBe("外观");
	expect(store.get(pageHeaderInfoAtom)).toBe("预览跟随当前外观");
	expect(store.get(pageHeaderRightSlotAtom)).toBeTruthy();

	// 新页面没有说明和操作时，上一页的内容必须一并消失。
	rerender({ title: "模型配置" });
	expect(store.get(pageHeaderTitleAtom)).toBe("模型配置");
	expect(store.get(pageHeaderInfoAtom)).toBeNull();
	expect(store.get(pageHeaderRightSlotAtom)).toBeNull();
});
