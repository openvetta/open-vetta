import {
	activeSessionAtom,
	defaultExecutionModeAtom,
	isStreamingAtom,
	type SessionExecutionMode,
	sessionExecutionModeAtom,
} from "@shared/store/atoms";
import { useSearch } from "@tanstack/react-router";
import { isSshProjectUri } from "@vetta/ssh-transport/project-uri";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
	ExecutionModeOptionModel,
	ExecutionModeSelectorViewProps,
} from "../components/execution-mode-selector/types";

const MODE_OPTIONS: Array<{
	mode: SessionExecutionMode;
	icon: string;
}> = [
	{ mode: "sandbox", icon: "icon-[solar--shield-linear]" },
	{ mode: "full-access", icon: "icon-[solar--shield-cross-linear]" },
];

export interface ExecutionModeSelectorBinding {
	/**
	 * 当前会话或待建会话所在的项目。远程项目（`ssh://…`）没有沙箱——沙箱只能约束本机进程，
	 * 主进程会把这类会话固定为完全访问；选择器据此如实显示并禁用沙箱选项，而不是让用户
	 * 选了沙箱再吃一条报错。
	 */
	readonly cwd?: string | null;
	readonly mode: SessionExecutionMode;
	readonly isStreaming: boolean;
	readonly onSelectMode: (mode: SessionExecutionMode) => Promise<void> | void;
}

export function useDefaultExecutionModeSelectorModel(): ExecutionModeSelectorViewProps {
	const activeSession = useAtomValue(activeSessionAtom);
	const isStreaming = useAtomValue(isStreamingAtom);
	const [mode, setMode] = useAtom(sessionExecutionModeAtom);
	const onSelectMode = useCallback(
		async (nextMode: SessionExecutionMode) => {
			const previousMode = mode;
			setMode(nextMode);
			if (!activeSession) return;
			try {
				await window.vetta.session.setExecutionMode(activeSession.runtimeId, nextMode);
			} catch (error) {
				setMode(previousMode);
				console.error("[ExecutionModeSelector] failed to switch execution mode:", error);
			}
		},
		[activeSession, mode, setMode],
	);
	const search = useSearch({ strict: false }) as { cwd?: string };
	const cwd = activeSession?.cwd ?? (search.cwd ? decodeURIComponent(search.cwd) : null);
	return useExecutionModeSelectorModel({ cwd, mode, isStreaming, onSelectMode });
}

export function useExecutionModeSelectorModel(binding: ExecutionModeSelectorBinding): ExecutionModeSelectorViewProps {
	const { t } = useTranslation("chat");
	const [open, setOpen] = useState(false);
	const [isSwitching, setIsSwitching] = useState(false);
	const [sandboxUnavailableReason, setSandboxUnavailableReason] = useState<string | null>(null);
	const [defaultMode, setDefaultMode] = useAtom(defaultExecutionModeAtom);
	const [isSavingDefault, setIsSavingDefault] = useState(false);
	const disabled = binding.isStreaming || isSwitching;
	const isRemoteProject = typeof binding.cwd === "string" && isSshProjectUri(binding.cwd);
	const effectiveMode: SessionExecutionMode = isRemoteProject ? "full-access" : binding.mode;

	// 每次展开都重读：沙盒可能刚被重新检测过，不能一直显示挂载时的结果。
	// biome-ignore lint/correctness/useExhaustiveDependencies: open 只用来触发重读
	useEffect(() => {
		void window.vetta.config.get().then((config) => {
			const capability = config.sandbox ?? config.linuxSandbox;
			if (capability?.status === "unavailable") {
				const reason = capability.reason ?? "unknown_error";
				const platform = "platform" in capability ? capability.platform : "linux";
				setSandboxUnavailableReason(t("executionModeSelector.sandboxUnavailable", { platform, reason }));
				return;
			}
			setSandboxUnavailableReason(null);
		});
	}, [t, open]);

	const sandboxBlockedReason = isRemoteProject
		? t("executionModeSelector.sandboxUnavailableRemote")
		: sandboxUnavailableReason;

	const labelFor = useCallback(
		(m: SessionExecutionMode): string =>
			m === "sandbox" ? t("executionModeSelector.sandbox.label") : t("executionModeSelector.fullAccess.label"),
		[t],
	);
	const titleFor = useCallback(
		(m: SessionExecutionMode): string =>
			m === "sandbox" ? t("executionModeSelector.sandbox.title") : t("executionModeSelector.fullAccess.title"),
		[t],
	);

	const options = useMemo(
		(): ExecutionModeOptionModel[] =>
			MODE_OPTIONS.map((option) => ({
				...option,
				label: labelFor(option.mode),
				title: option.mode === "sandbox" && sandboxBlockedReason ? sandboxBlockedReason : titleFor(option.mode),
				disabled: option.mode === "sandbox" && !!sandboxBlockedReason,
				selected: option.mode === effectiveMode,
			})),
		[sandboxBlockedReason, labelFor, titleFor, effectiveMode],
	);

	const selectedOption = options.find((option) => option.mode === effectiveMode) ?? options[0];

	const handleSelect = useCallback(
		async (nextMode: SessionExecutionMode) => {
			if (disabled || nextMode === effectiveMode) return;
			if (nextMode === "sandbox" && sandboxBlockedReason) return;
			setIsSwitching(true);
			try {
				await binding.onSelectMode(nextMode);
			} finally {
				setIsSwitching(false);
			}
		},
		[binding, disabled, effectiveMode, sandboxBlockedReason],
	);

	const handleSetDefault = useCallback(async () => {
		setIsSavingDefault(true);
		try {
			// 先落盘再改 atom：没有会话打开时改 atom 会连带改当前选择，失败后再回滚会把它也改掉。
			await window.vetta.config.set({ defaultExecutionMode: effectiveMode });
			setDefaultMode(effectiveMode);
		} catch (error) {
			console.error("[ExecutionModeSelector] failed to save default execution mode:", error);
		} finally {
			setIsSavingDefault(false);
		}
	}, [effectiveMode, setDefaultMode]);

	return {
		open,
		disabled,
		selectedOption,
		options,
		// 远程项目的完全访问是被固定的，不是用户的选择，不提供把它设成全局默认的入口。
		defaultMode: isRemoteProject
			? undefined
			: {
					mode: defaultMode,
					badge: t("executionModeSelector.defaultBadge"),
					actionLabel: t("executionModeSelector.setDefault.label", { mode: selectedOption.label }),
					actionTitle: t("executionModeSelector.setDefault.title"),
					disabled: isSavingDefault || selectedOption.disabled || defaultMode === effectiveMode,
					onSetDefault: () => void handleSetDefault(),
				},
		onOpenChange: setOpen,
		onSelect: (nextMode) => void handleSelect(nextMode as SessionExecutionMode),
	};
}
