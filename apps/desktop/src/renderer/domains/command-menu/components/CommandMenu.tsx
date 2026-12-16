import { commandMenuOpenAtom, type SessionExecutionMode } from "@shared/store/atoms";
import { CommandMenuView } from "@vetta-org/theme-ui/overlays/CommandMenuView";
import { useAtomValue } from "jotai";
import { memo, useEffect, useRef, useState, type JSX } from "react";
import { useCommandMenuModel } from "../hooks/useCommandMenuModel";

const EXIT_UNMOUNT_DELAY_MS = 200;

interface CommandMenuProps {
	/** 与 Sidebar 共用宿主那一份实现，会话打开的落点逻辑不复制第二遍。 */
	readonly onOpenSession: (
		cwd: string,
		sessionPath?: string,
		executionMode?: SessionExecutionMode,
	) => Promise<void>;
}

function CommandMenuMounted({ onOpenSession }: CommandMenuProps): JSX.Element {
	const model = useCommandMenuModel({ onOpenSession });
	const inputRef = useRef<HTMLInputElement | null>(null);

	// 打开后把焦点交给输入框：唤起后的第一动作永远是打字。
	useEffect(() => {
		if (!model.open) return;
		const frame = requestAnimationFrame(() => inputRef.current?.focus());
		return () => cancelAnimationFrame(frame);
	}, [model.open]);

	return (
		<CommandMenuView
			open={model.open}
			query={model.query}
			groups={model.groups}
			selectedId={model.selectedId}
			labels={model.labels}
			toggleShortcut={model.toggleShortcut}
			onNewSession={model.onNewSession}
			newSessionShortcut={model.newSessionShortcut}
			onMarkAllRead={model.onMarkAllRead}
			inputRef={inputRef}
			onQueryChange={model.onQueryChange}
			onHoverItem={model.onHoverItem}
			onActivateItem={model.onActivateItem}
			onClose={model.onClose}
		/>
	);
}

/**
 * Desktop 适配层：把 model 接到 theme-ui 的纯展示组件上。
 * 关闭态退场结束后卸载 model，避免后台会话状态高频变动时触发隐藏面板重渲染。
 */
export const CommandMenu = memo(function CommandMenu({ onOpenSession }: CommandMenuProps): JSX.Element | null {
	const open = useAtomValue(commandMenuOpenAtom);
	const [mounted, setMounted] = useState(open);

	useEffect(() => {
		if (open) {
			setMounted(true);
			return;
		}
		if (!mounted) return;
		const timer = window.setTimeout(() => setMounted(false), EXIT_UNMOUNT_DELAY_MS);
		return () => window.clearTimeout(timer);
	}, [open, mounted]);

	if (!mounted) return null;
	return <CommandMenuMounted onOpenSession={onOpenSession} />;
});
