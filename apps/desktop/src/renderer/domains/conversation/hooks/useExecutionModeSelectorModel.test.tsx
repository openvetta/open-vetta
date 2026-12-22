// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { defaultExecutionModeAtom, sessionExecutionModeAtom } from "@shared/store/atoms";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useExecutionModeSelectorModel } from "./useExecutionModeSelectorModel";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe("执行模式选择器", () => {
	beforeEach(() => {
		(window as unknown as { vetta: unknown }).vetta = {
			config: { get: vi.fn(async () => ({ sandbox: { status: "available" } })) },
		};
	});

	it("远程项目如实显示完全访问，沙盒选项禁用并说明原因，点了也不会去切换", async () => {
		// 主进程会把远程会话固定为完全访问；界面若仍显示「沙盒」，用户以为受保护而实际没有。
		const onSelectMode = vi.fn();
		const { result } = renderHook(() =>
			useExecutionModeSelectorModel({
				cwd: "ssh://host-1/srv/app",
				mode: "sandbox",
				isStreaming: false,
				onSelectMode,
			}),
		);
		await waitFor(() => expect(result.current.selectedOption.mode).toBe("full-access"));

		const sandbox = result.current.options.find((option) => option.mode === "sandbox");
		expect(sandbox).toMatchObject({
			disabled: true,
			selected: false,
			title: "executionModeSelector.sandboxUnavailableRemote",
		});

		act(() => result.current.onSelect("sandbox"));
		expect(onSelectMode).not.toHaveBeenCalled();
	});

	it("本地项目照常可以在两种模式间切换", async () => {
		const onSelectMode = vi.fn();
		const { result } = renderHook(() =>
			useExecutionModeSelectorModel({ cwd: "/work/app", mode: "sandbox", isStreaming: false, onSelectMode }),
		);
		await waitFor(() => expect(result.current.selectedOption.mode).toBe("sandbox"));
		expect(result.current.options.every((option) => !option.disabled)).toBe(true);

		act(() => result.current.onSelect("full-access"));
		await waitFor(() => expect(onSelectMode).toHaveBeenCalledWith("full-access"));
	});

	describe("设为默认", () => {
		function renderLocal(cwd = "/work/app") {
			const store = createStore();
			store.set(defaultExecutionModeAtom, "sandbox");
			store.set(sessionExecutionModeAtom, "full-access");
			const view = renderHook(
				() => useExecutionModeSelectorModel({ cwd, mode: "full-access", isStreaming: false, onSelectMode: vi.fn() }),
				{ wrapper: ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider> },
			);
			return { store, ...view };
		}

		it("把当前模式存为默认，存好后入口变为不可用", async () => {
			let saved: Record<string, unknown> = { defaultExecutionMode: "sandbox" };
			Object.assign(window.vetta.config, {
				set: async (patch: Record<string, unknown>) => {
					saved = { ...saved, ...patch };
				},
			});
			const { result, store } = renderLocal();
			expect(result.current.defaultMode).toMatchObject({ mode: "sandbox", disabled: false });

			act(() => result.current.defaultMode?.onSetDefault());
			await waitFor(() => expect(result.current.defaultMode).toMatchObject({ mode: "full-access", disabled: true }));
			expect(saved.defaultExecutionMode).toBe("full-access");
			expect(store.get(defaultExecutionModeAtom)).toBe("full-access");
		});

		it("保存失败时默认值和当前选择都不变，可以再试", async () => {
			const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
			Object.assign(window.vetta.config, { set: vi.fn(async () => Promise.reject(new Error("disk"))) });
			const { result, store } = renderLocal();

			act(() => result.current.defaultMode?.onSetDefault());
			expect(result.current.defaultMode?.disabled).toBe(true);
			await waitFor(() => expect(result.current.defaultMode).toMatchObject({ mode: "sandbox", disabled: false }));
			expect(store.get(sessionExecutionModeAtom)).toBe("full-access");
			error.mockRestore();
		});

		it("远程项目不提供设为默认", async () => {
			const { result } = renderLocal("ssh://host-1/srv/app");
			await waitFor(() => expect(result.current.selectedOption.mode).toBe("full-access"));
			expect(result.current.defaultMode).toBeUndefined();
		});
	});
});
