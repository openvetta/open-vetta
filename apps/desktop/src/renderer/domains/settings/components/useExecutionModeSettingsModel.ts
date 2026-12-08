import { type SessionExecutionMode, sessionExecutionModeAtom } from "@shared/store/atoms";
import { useAtom } from "jotai";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { SETTINGS_SECTION } from "../registry";
import { recordSettingsUsage } from "./recordSettingsUsage";

export interface ExecutionModeSettingsModel {
	readonly executionMode: SessionExecutionMode;
	readonly sandboxUnavailableReason: string | null;
	readonly labels: {
		readonly sectionTitle: string;
		readonly title: string;
		readonly description: string;
		readonly fullAccess: string;
		readonly useSandbox: string;
	};
	readonly actions: {
		readonly changeExecutionMode: (mode: string) => Promise<void>;
	};
}

interface SandboxUnavailableInfo {
	readonly platform: string;
	readonly reason: string;
}

export function useExecutionModeSettingsModel(): ExecutionModeSettingsModel {
	const { t } = useTranslation("settings");
	const [executionMode, setExecutionMode] = useAtom(sessionExecutionModeAtom);
	const [sandboxUnavailable, setSandboxUnavailable] = useState<SandboxUnavailableInfo | null>(null);

	// 刻意不依赖 `t`：把不可用的结构化字段留在状态里、渲染期再翻译，避免每次重渲染重复发 config.get IPC。
	useEffect(() => {
		let cancelled = false;
		void window.vetta.config.get().then((config) => {
			if (cancelled) return;
			const mode = config.defaultExecutionMode ?? "full-access";
			setExecutionMode(mode);
			localStorage.setItem("vetta-session-execution-mode", mode);
			const capability = config.sandbox ?? config.linuxSandbox;
			if (capability?.status === "unavailable") {
				const reason = capability.reason ?? "unknown_error";
				const platform = "platform" in capability ? capability.platform : "linux";
				setSandboxUnavailable({ platform, reason });
				return;
			}
			setSandboxUnavailable(null);
		});
		return () => {
			cancelled = true;
		};
	}, [setExecutionMode]);

	const sandboxUnavailableReason = useMemo(
		() =>
			sandboxUnavailable
				? t("sandboxUnavailable", { platform: sandboxUnavailable.platform, reason: sandboxUnavailable.reason })
				: null,
		[sandboxUnavailable, t],
	);

	const changeExecutionMode = useCallback(
		async (mode: string) => {
			const nextMode = mode as SessionExecutionMode;
			if (nextMode === executionMode) return;
			if (nextMode === "sandbox" && sandboxUnavailable) return;
			const previousMode = executionMode;
			setExecutionMode(nextMode);
			localStorage.setItem("vetta-session-execution-mode", nextMode);
			try {
				await window.vetta.config.set({ defaultExecutionMode: nextMode });
				recordSettingsUsage({ tab: "permissions", action: "changed", target: "execution-mode", value: nextMode });
			} catch (error) {
				setExecutionMode(previousMode);
				localStorage.setItem("vetta-session-execution-mode", previousMode);
				console.error("[PermissionsSettings] failed to switch execution mode:", error);
			}
		},
		[executionMode, sandboxUnavailable, setExecutionMode],
	);

	const labels = useMemo(
		() => ({
			sectionTitle: t(SETTINGS_SECTION["permissions-execution"].titleKey),
			title: t("sandbox.title"),
			description: t("sandbox.description"),
			fullAccess: t("fullAccess"),
			useSandbox: t("useSandbox"),
		}),
		[t],
	);

	return {
		executionMode,
		sandboxUnavailableReason,
		labels,
		actions: {
			changeExecutionMode,
		},
	};
}
