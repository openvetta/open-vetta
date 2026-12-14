import type { DesktopActionApprovalRequest } from "@preload/api.js";
import type { ThemeMode } from "@shared/store/atoms";
import { themeModeAtom, themeNameAtom } from "@shared/store/atoms";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatApprovalWhyConfirm } from "../approvalCopy";
import { useActionApproval } from "../useActionApproval";
import type { AppearanceApprovalDrawerViewProps } from "./AppearanceApprovalDrawerView";

function isThemeSetInput(input: DesktopActionApprovalRequest["input"]): input is {
	type: "set";
	mode?: ThemeMode;
	themeId?: string;
	approvalUi?: string;
} {
	if (typeof input !== "object" || input === null || Array.isArray(input)) return false;
	const value = input as Record<string, unknown>;
	return (
		value.type === "set" &&
		(value.mode === undefined || value.mode === "light" || value.mode === "dark" || value.mode === "auto") &&
		(value.themeId === undefined || typeof value.themeId === "string")
	);
}

export interface ThemeChangeApprovalModel {
	readonly approvalId: string;
	readonly drawer: Omit<AppearanceApprovalDrawerViewProps, "children">;
	readonly hasInput: boolean;
	readonly mode: ThemeMode;
	readonly themeId: string;
	readonly rawInput: unknown;
	readonly approvalUi: string | undefined;
	readonly onModeChange: (mode: ThemeMode) => void;
	readonly onThemeChange: (themeId: string) => void;
}

export function useThemeChangeApprovalModel(): ThemeChangeApprovalModel | null {
	const approval = useActionApproval("appearance.theme-change");
	const { t } = useTranslation("common");
	const currentMode = useAtomValue(themeModeAtom);
	const currentThemeId = useAtomValue(themeNameAtom);
	const input = approval && isThemeSetInput(approval.request.input) ? approval.request.input : null;
	const approvalId = approval?.request.approvalId ?? null;
	const [draft, setDraft] = useState<{ approvalId: string; mode?: ThemeMode; themeId?: string } | null>(null);
	const activeDraft = approvalId && draft?.approvalId === approvalId ? draft : null;
	const mode = activeDraft?.mode ?? input?.mode ?? currentMode;
	const themeId = activeDraft?.themeId ?? input?.themeId ?? currentThemeId;

	if (!approval) return null;

	const { request, responding, error, approve, reject } = approval;
	const onModeChange = (nextMode: ThemeMode): void => {
		setDraft((prev) => ({
			approvalId: request.approvalId,
			mode: nextMode,
			themeId: prev?.approvalId === request.approvalId ? prev.themeId : undefined,
		}));
	};
	const onThemeChange = (nextThemeId: string): void => {
		setDraft((prev) => ({
			approvalId: request.approvalId,
			mode: prev?.approvalId === request.approvalId ? prev.mode : undefined,
			themeId: nextThemeId,
		}));
	};
	return {
		approvalId: request.approvalId,
		drawer: {
			canConfirm: !!input,
			countdown: approval.countdown.formatted,
			error,
			labels: {
				confirm: t("appearanceApproval.confirmChange"),
				permission: formatApprovalWhyConfirm(t, request.permission),
				reject: t("actionApproval.reject"),
				responding: t("appearanceApproval.submitting"),
			},
			onConfirm: () =>
				approve({
					type: "set",
					mode,
					themeId,
					approvalUi: input?.approvalUi ?? "appearance.theme-change",
				}),
			onReject: reject,
			responding,
			summary: request.summary,
			title: t("appearanceApproval.themeChangeTitle"),
		},
		hasInput: !!input,
		mode,
		themeId,
		rawInput: request.input,
		approvalUi: input?.approvalUi,
		onModeChange,
		onThemeChange,
	};
}
