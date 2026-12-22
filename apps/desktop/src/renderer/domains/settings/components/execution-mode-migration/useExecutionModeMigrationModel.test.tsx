// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const wizardState = vi.hoisted(() => ({ completed: true }));

vi.mock("@domains/setup-wizard", () => ({
	isSetupWizardCompleted: () => wizardState.completed,
}));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

import { activeSessionAtom, pendingSessionOpenAtom, sessionExecutionModeAtom, toastsAtom } from "@shared/store/atoms";
import { getDefaultStore } from "jotai";
import { useExecutionModeMigrationModel } from "./useExecutionModeMigrationModel";

const store = getDefaultStore();

/** 主进程侧的最小替身：配置里的默认值与会话实际模式分开保存，才能看出两者是否一致。 */
function installVetta(options: { sessionMode?: "sandbox" | "full-access"; switchError?: Error } = {}) {
	const backend = {
		defaultMode: "full-access",
		sessionMode: options.sessionMode ?? "full-access",
	};
	(window as unknown as { vetta: unknown }).vetta = {
		config: {
			get: async () => ({
				defaultExecutionMode: "full-access",
				executionModeDefaultSource: "legacy-unconfirmed",
				sandbox: { status: "available" },
			}),
			set: async (patch: { defaultExecutionMode: string }) => {
				backend.defaultMode = patch.defaultExecutionMode;
			},
		},
		session: {
			setExecutionMode: async (_sessionId: string, mode: "sandbox" | "full-access") => {
				if (options.switchError) throw options.switchError;
				backend.sessionMode = mode;
			},
		},
	};
	return backend;
}

function openSession(cwd: string, mode: "sandbox" | "full-access") {
	store.set(activeSessionAtom, { cwd, sessionPath: "/sessions/old.jsonl", runtimeId: "runtime-1" });
	store.set(sessionExecutionModeAtom, mode);
}

describe("useExecutionModeMigrationModel", () => {
	beforeEach(() => {
		wizardState.completed = true;
		localStorage.clear();
		store.set(activeSessionAtom, null);
		store.set(pendingSessionOpenAtom, null);
		store.set(sessionExecutionModeAtom, "full-access");
	});

	it("opens for legacy-unconfirmed configs and switches to sandbox on confirm", async () => {
		let saved: unknown;
		const set = vi.fn(async (patch: unknown) => {
			saved = patch;
		});
		(window as unknown as { vetta: unknown }).vetta = {
			config: {
				get: vi.fn(async () => ({
					defaultExecutionMode: "full-access",
					executionModeDefaultSource: "legacy-unconfirmed",
					sandbox: { status: "available" },
				})),
				set,
			},
		};

		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await waitFor(() => expect(result.current.open).toBe(true));
		expect(result.current.sandboxUnavailableReason).toBeNull();

		await act(async () => {
			await result.current.onChooseSandbox();
		});
		expect(saved).toEqual({ defaultExecutionMode: "sandbox" });
		expect(localStorage.getItem("vetta-session-execution-mode")).toBe("sandbox");
		expect(result.current.open).toBe(false);
	});

	it("surfaces unavailable sandbox reason when sandbox backend is unavailable", async () => {
		(window as unknown as { vetta: unknown }).vetta = {
			config: {
				get: vi.fn(async () => ({
					defaultExecutionMode: "full-access",
					executionModeDefaultSource: "legacy-unconfirmed",
					sandbox: { status: "unavailable", reason: "binary_not_found" },
				})),
				set: vi.fn(async () => undefined),
			},
		};

		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await waitFor(() => expect(result.current.open).toBe(true));
		expect(result.current.sandboxUnavailableReason).toBe("chat:sandboxReason.binary_not_found");
	});

	it("stays closed when executionModeDefaultSource is user or factory", async () => {
		(window as unknown as { vetta: unknown }).vetta = {
			config: {
				get: vi.fn(async () => ({
					defaultExecutionMode: "full-access",
					executionModeDefaultSource: "user",
				})),
				set: vi.fn(async () => undefined),
			},
		};

		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await waitFor(() => expect(result.current.open).toBe(false));
	});

	it("switches the session restored at startup together with the default", async () => {
		const backend = installVetta();
		store.set(pendingSessionOpenAtom, { cwd: "/work/app", sessionPath: "/sessions/old.jsonl", interactionId: "" });
		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await act(async () => {});
		// 恢复途中确认会漏掉还没就绪的会话，所以弹窗等恢复结束才出现。
		expect(result.current.open).toBe(false);

		act(() => {
			openSession("/work/app", "full-access");
			store.set(pendingSessionOpenAtom, null);
		});
		expect(result.current.open).toBe(true);
		await act(async () => {
			await result.current.onChooseSandbox();
		});

		expect(backend).toEqual({ defaultMode: "sandbox", sessionMode: "sandbox" });
		expect(store.get(sessionExecutionModeAtom)).toBe("sandbox");
		expect(result.current.open).toBe(false);
	});

	it("keeps showing full access when the open session could not be switched", async () => {
		const backend = installVetta({ switchError: new Error("switch failed") });
		openSession("/work/app", "full-access");
		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await waitFor(() => expect(result.current.open).toBe(true));
		await act(async () => {
			await result.current.onChooseSandbox();
		});

		expect(backend).toEqual({ defaultMode: "sandbox", sessionMode: "full-access" });
		expect(store.get(sessionExecutionModeAtom)).toBe("full-access");
		expect(store.get(toastsAtom).at(-1)?.variant).toBe("error");
	});

	it("leaves an open SSH session on full access while changing the default", async () => {
		const backend = installVetta();
		openSession("ssh://h1/srv/app", "full-access");
		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await waitFor(() => expect(result.current.open).toBe(true));
		await act(async () => {
			await result.current.onChooseSandbox();
		});

		expect(backend).toEqual({ defaultMode: "sandbox", sessionMode: "full-access" });
	});

	it("does not loosen a sandboxed open session when full access is kept as default", async () => {
		const backend = installVetta({ sessionMode: "sandbox" });
		openSession("/work/app", "sandbox");
		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await waitFor(() => expect(result.current.open).toBe(true));
		await act(async () => {
			await result.current.onKeepFullAccess();
		});

		expect(backend).toEqual({ defaultMode: "full-access", sessionMode: "sandbox" });
		expect(store.get(sessionExecutionModeAtom)).toBe("sandbox");
	});
});
