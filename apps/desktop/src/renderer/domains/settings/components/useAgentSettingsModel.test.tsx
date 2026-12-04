// @vitest-environment jsdom

import { initI18n } from "@shared/i18n";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useAgentSettingsModel } from "./useAgentSettingsModel";

initI18n();

function installVetta(config: Record<string, unknown>) {
	const set = vi.fn(async () => undefined);
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			session: {
				getPersonas: async () => [],
				getPersonalization: async () => ({ personaId: "default", customPrompt: "" }),
			},
			config: { get: async () => config, set },
			appMonitor: { recordEvent: vi.fn() },
		},
	});
	return { set };
}

describe("在输入框中引用 MCP", () => {
	it("缺省关闭，打开后写入顶层 inputMcpReferences 而不是 experimental", async () => {
		const { set } = installVetta({});
		const { result } = renderHook(() => useAgentSettingsModel());
		await waitFor(() => expect(result.current.labels.inputMcpReferences).toBeTruthy());
		expect(result.current.inputMcpReferencesEnabled).toBe(false);

		act(() => result.current.actions.toggleInputMcpReferences(true));

		expect(result.current.inputMcpReferencesEnabled).toBe(true);
		expect(set).toHaveBeenCalledWith({ inputMcpReferences: true });
	});

	it("读出已保存的开启状态", async () => {
		installVetta({ inputMcpReferences: true });
		const { result } = renderHook(() => useAgentSettingsModel());
		await waitFor(() => expect(result.current.inputMcpReferencesEnabled).toBe(true));
	});
});
