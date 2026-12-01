import { resolveCommandMenuTriggerIndicator } from "@domains/command-menu/lib/trigger-indicator";
import { formatShortcut } from "@shared/lib/platform";
import { getEffectiveShortcut, loadShortcutBindings } from "@shared/lib/shortcuts";
import { commandMenuOpenAtom } from "@shared/store/atoms";
import { attentionSessionPathsAtom } from "@shared/store/attention-sessions-atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import { runningSessionPathsAtom } from "@shared/store/running-sessions-atoms";
import { ActivityStatusDot } from "@vetta-org/theme-ui/shared";
import { Button } from "@vetta-org/ui/button";
import { cn } from "@vetta-org/ui/utils";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect, useMemo, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";

/**
 * 侧栏顶部的 Command Menu 入口。
 *
 * 主入口是 ⌘T，这个按钮只是可发现性的兜底，因此保持原来的图标按钮形态：顶栏在
 * mac 上要给红绿灯让出 78px，侧栏最窄 180px 时留给 actions 的净宽不足 70px，
 * 放不下「输入框样式」的触发条。快捷键提示挂在 title 上，并跟随用户改键。
 *
 * 面板里「进行中」组有会话时，图标右上角挂一颗角标：等回答为琥珀色、跑完未看为主色
 * 静止点、只是在跑为主色呼吸点（动画由 live-animations 统一挂，不另起帧循环）。
 */
export function SidebarCommandMenuTrigger(): JSX.Element {
	const { t } = useTranslation("common");
	const setOpen = useSetAtom(commandMenuOpenAtom);
	const [shortcut, setShortcut] = useState("");
	const runningPaths = useAtomValue(runningSessionPathsAtom);
	const waitingPaths = useAtomValue(pendingInteractionPathsAtom);
	const attentionPaths = useAtomValue(attentionSessionPathsAtom);
	const indicator = useMemo(
		() => resolveCommandMenuTriggerIndicator({ runningPaths, waitingPaths, attentionPaths }),
		[runningPaths, waitingPaths, attentionPaths],
	);

	useEffect(() => {
		let active = true;
		const apply = (bindings: Parameters<typeof getEffectiveShortcut>[1]) => {
			if (active) setShortcut(getEffectiveShortcut("open-command-menu", bindings));
		};
		void loadShortcutBindings().then(apply);
		return window.vetta.config.onShortcutsChanged((event) => apply(event.bindings ?? {}));
	}, []);

	const label = t("commandMenu.trigger");
	const base = shortcut ? `${label} (${formatShortcut(shortcut)})` : label;
	const hint = indicator ? `${base} · ${t(`commandMenu.sessionStatus.${indicator}`)}` : base;

	return (
		<Button
			className="no-drag"
			aria-label={hint}
			size="icon-sm"
			title={hint}
			type="button"
			variant="ghost"
			onClick={() => setOpen(true)}
		>
			<span aria-hidden="true" className="relative flex size-3.5 items-center justify-center">
				<span className="icon-[solar--command-linear] size-3.5" />
				{indicator === "running" ? (
					<ActivityStatusDot pulse tone="primary" className="absolute -right-[3px] -top-[3px]" />
				) : indicator ? (
					<span
						data-trigger-indicator={indicator}
						className={cn(
							"absolute -right-0.5 -top-0.5 size-1.5 rounded-full",
							indicator === "waiting" ? "bg-amber-500" : "bg-primary",
						)}
					/>
				) : null}
			</span>
		</Button>
	);
}
