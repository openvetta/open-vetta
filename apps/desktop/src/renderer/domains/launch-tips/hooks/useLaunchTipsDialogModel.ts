import { isSetupWizardCompleted } from "@shared/setup-wizard/storage";
import { useShortcutScope } from "@shared/shortcuts";
import { confirmDialogAtom, updaterStateAtom } from "@shared/store/atoms";
import type { LaunchTipsDialogViewProps } from "@vetta-org/theme-ui/overlays";
import { useAtomValue, useSetAtom } from "jotai";
import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LAUNCH_TIPS } from "../definitions";
import { LAUNCH_TIPS_REPLAY_EVENT } from "../events";
import { compareLaunchTipsVersions, selectLatestLaunchTips, selectLaunchTipsForUpdate } from "../select";
import { readLaunchTipsSeenVersion, writeLaunchTipsSeenVersion } from "../storage";
import type { LaunchTipsDefinition } from "../types";

interface ActiveLaunchTips {
	readonly definition: LaunchTipsDefinition;
	/** auto：升级后首次启动自动弹出，关闭后记录已看版本；replay：从「关于 Vetta」重播。 */
	readonly mode: "auto" | "replay";
}

export function useLaunchTipsDialogModel(): LaunchTipsDialogViewProps {
	const { t } = useTranslation("common");
	const currentVersion = useAtomValue(updaterStateAtom).currentVersion;
	const confirmOpen = useAtomValue(confirmDialogAtom) !== null;
	const setConfirmDialog = useSetAtom(confirmDialogAtom);
	const [active, setActive] = useState<ActiveLaunchTips | null>(null);
	const [index, setIndex] = useState(0);
	const checkedVersionRef = useRef<string | null>(null);

	// 更新后首次启动：当前版本比上次记录的新时，展示区间内最新的一组启动提示。
	useEffect(() => {
		if (!currentVersion || checkedVersionRef.current === currentVersion) return;
		checkedVersionRef.current = currentVersion;
		const seenVersion = readLaunchTipsSeenVersion();
		if (!seenVersion) {
			// 全新安装交给首次启动向导；老用户升级到首次带上启动提示的版本时仍应看到本版提示。
			if (isSetupWizardCompleted()) {
				const definition = selectLatestLaunchTips(LAUNCH_TIPS, currentVersion);
				if (definition) {
					setIndex(0);
					setActive({ definition, mode: "auto" });
					return;
				}
			}
			writeLaunchTipsSeenVersion(currentVersion);
			return;
		}
		if (compareLaunchTipsVersions(currentVersion, seenVersion) <= 0) return;
		const definition = selectLaunchTipsForUpdate(LAUNCH_TIPS, seenVersion, currentVersion);
		if (!definition) {
			writeLaunchTipsSeenVersion(currentVersion);
			return;
		}
		setIndex(0);
		setActive({ definition, mode: "auto" });
	}, [currentVersion]);

	// 「关于 Vetta」里重播：只打开当前版本可用的最新一组，不改动已看版本。
	useEffect(() => {
		const onReplay = () => {
			if (!currentVersion) return;
			const definition = selectLatestLaunchTips(LAUNCH_TIPS, currentVersion);
			if (!definition) return;
			setIndex(0);
			setActive({ definition, mode: "replay" });
		};
		window.addEventListener(LAUNCH_TIPS_REPLAY_EVENT, onReplay);
		return () => window.removeEventListener(LAUNCH_TIPS_REPLAY_EVENT, onReplay);
	}, [currentVersion]);

	const finish = useCallback(() => {
		if (active?.mode === "auto" && currentVersion) writeLaunchTipsSeenVersion(currentVersion);
		setActive(null);
		setIndex(0);
	}, [active, currentVersion]);

	const skip = useCallback(() => {
		if (!active) return;
		if (active.definition.level !== "strong") {
			finish();
			return;
		}
		setConfirmDialog({
			title: t("launchTips.skipConfirmTitle"),
			message: t("launchTips.skipConfirmMessage"),
			confirmLabel: t("launchTips.skipConfirmAction"),
			cancelLabel: t("launchTips.skipConfirmCancel"),
			onConfirm: finish,
		});
	}, [active, finish, setConfirmDialog, t]);

	const next = useCallback(() => {
		if (!active) return;
		if (index >= active.definition.slides.length - 1) {
			finish();
			return;
		}
		setIndex((value) => Math.min(value + 1, active.definition.slides.length - 1));
	}, [active, finish, index]);

	const back = useCallback(() => setIndex((value) => Math.max(0, value - 1)), []);

	useShortcutScope({
		id: "modal:launch-tips",
		kind: "modal",
		active: active !== null && !confirmOpen,
		exclusive: true,
		bindings: [{ key: "escape", run: skip }],
	});

	const slides = useMemo(
		() =>
			active
				? active.definition.slides.map((slide) => ({
						id: slide.id,
						content: createElement(slide.component),
					}))
				: [],
		[active],
	);
	const total = active?.definition.slides.length ?? 0;

	return {
		visible: active !== null && total > 0,
		title: t("launchTips.ariaLabel"),
		description: t("launchTips.description"),
		slides,
		index: Math.max(0, Math.min(index, total - 1)),
		labels: {
			back: t("launchTips.back"),
			done: t("launchTips.done"),
			next: t("launchTips.next"),
			skip: t("launchTips.skip"),
		},
		onNext: next,
		onBack: back,
		onSkip: skip,
	};
}
