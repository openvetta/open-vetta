import { isSetupWizardCompleted } from "@domains/setup-wizard";
import { activeSessionAtom, pendingSessionOpenAtom, sessionExecutionModeAtom, showToast } from "@shared/store/atoms";
import { isSshProjectUri } from "@vetta/ssh-transport/project-uri";
import { useAtomValue, useStore } from "jotai";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

export interface ExecutionModeMigrationModel {
	readonly open: boolean;
	readonly saving: boolean;
	readonly sandboxUnavailableReason: string | null;
	readonly onChooseSandbox: () => Promise<void>;
	readonly onKeepFullAccess: () => Promise<void>;
	readonly onDismiss: () => void;
}

export function useExecutionModeMigrationModel(): ExecutionModeMigrationModel {
	const { t } = useTranslation(["settings", "chat"]);
	const store = useStore();
	// 启动时会自动恢复上次的会话。恢复途中确认会漏掉这个还没就绪的会话，所以等它结束再弹窗。
	const isOpeningSession = useAtomValue(pendingSessionOpenAtom) !== null;
	const [open, setOpen] = useState(false);
	const [saving, setSaving] = useState(false);
	const [sandboxUnavailableReasonKey, setSandboxUnavailableReasonKey] = useState<string | null>(null);

	useEffect(() => {
		if (!isSetupWizardCompleted()) return;
		let cancelled = false;
		void window.vetta.config.get().then((config) => {
			if (cancelled) return;
			if (config.executionModeDefaultSource !== "legacy-unconfirmed") return;
			const capability = config.sandbox ?? config.linuxSandbox;
			if (capability?.status === "unavailable") {
				setSandboxUnavailableReasonKey(capability.reason ?? "unknown_error");
			} else {
				setSandboxUnavailableReasonKey(null);
			}
			setOpen(true);
		});
		return () => {
			cancelled = true;
		};
	}, []);

	const commitMode = useCallback(
		async (mode: "sandbox" | "full-access") => {
			setSaving(true);
			try {
				await window.vetta.config.set({ defaultExecutionMode: mode });
				localStorage.setItem("vetta-session-execution-mode", mode);
				setOpen(false);

				// sessionExecutionModeAtom 显示的是当前会话的实际模式，只有会话真的切过去了才能改。
				const activeSession = store.get(activeSessionAtom);
				if (activeSession && !isSshProjectUri(activeSession.cwd)) {
					// 保留完全访问只决定默认值，不放宽用户已切到沙盒的会话。
					if (mode === "full-access") return;
					try {
						await window.vetta.session.setExecutionMode(activeSession.runtimeId, mode);
					} catch (error) {
						console.error("[ExecutionModeMigration] failed to switch the open session:", error);
						showToast({
							variant: "error",
							message: t("settings:executionModeMigration.currentSessionFailed"),
						});
						return;
					}
				}
				store.set(sessionExecutionModeAtom, mode);
			} finally {
				setSaving(false);
			}
		},
		[store, t],
	);

	const onChooseSandbox = useCallback(() => commitMode("sandbox"), [commitMode]);
	const onKeepFullAccess = useCallback(() => commitMode("full-access"), [commitMode]);
	const onDismiss = useCallback(() => setOpen(false), []);

	const sandboxUnavailableReason =
		sandboxUnavailableReasonKey === null
			? null
			: t(`chat:sandboxReason.${sandboxUnavailableReasonKey}`, { defaultValue: sandboxUnavailableReasonKey });

	return {
		open: open && !isOpeningSession,
		saving,
		sandboxUnavailableReason,
		onChooseSandbox,
		onKeepFullAccess,
		onDismiss,
	};
}
