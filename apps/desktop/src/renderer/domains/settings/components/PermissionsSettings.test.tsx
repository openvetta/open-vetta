// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@shared/lib/platform", () => ({ isMac: false, isWindows: true }));

const { PermissionsSettings } = await import("./PermissionsSettings");

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("PermissionsSettings · 安全与权限", () => {
	it("非 macOS 平台展示执行安全并可持久化切换，不触发 macOS 系统权限检查", async () => {
		const user = userEvent.setup();
		const persisted: { defaultExecutionMode: "sandbox" | "full-access" } = { defaultExecutionMode: "sandbox" };
		const recordedEvents: unknown[] = [];
		let systemPermissionChecked = false;
		(window as unknown as { vetta: unknown }).vetta = {
			appMonitor: {
				recordEvent: (event: unknown) => {
					recordedEvents.push(event);
				},
			},
			config: {
				get: async () => ({ defaultExecutionMode: persisted.defaultExecutionMode }),
				set: async (patch: { defaultExecutionMode?: "sandbox" | "full-access" }) => {
					if (patch.defaultExecutionMode) persisted.defaultExecutionMode = patch.defaultExecutionMode;
				},
			},
			permissions: {
				checkAll: async () => {
					systemPermissionChecked = true;
					return {};
				},
				openPane: async () => undefined,
			},
		};

		const store = createStore();
		render(
			<Provider store={store}>
				<PermissionsSettings />
			</Provider>,
		);

		expect(await screen.findByText("section_permissions-execution")).toBeTruthy();
		expect(await screen.findByRole("button", { name: "useSandbox" })).toBeTruthy();
		expect(screen.queryByText("section_permissions-system")).toBeNull();
		expect(systemPermissionChecked).toBe(false);

		await user.click(screen.getByRole("button", { name: "useSandbox" }));
		await user.click(await screen.findByRole("button", { name: "fullAccess" }));

		await waitFor(() => expect(persisted.defaultExecutionMode).toBe("full-access"));
		expect(recordedEvents).toEqual([
			{
				type: "settings.changed",
				tab: "permissions",
				action: "changed",
				target: "execution-mode",
				value: "full-access",
			},
		]);
		expect(screen.getByRole("button", { name: "fullAccess" })).toBeTruthy();
	});
});
