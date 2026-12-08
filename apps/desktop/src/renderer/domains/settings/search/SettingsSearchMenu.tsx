import { CommandMenuView } from "@vetta-org/theme-ui/overlays/CommandMenuView";
import { type JSX, useEffect, useRef } from "react";
import { type UseSettingsSearchModelArgs, useSettingsSearchModel } from "./useSettingsSearchModel";

/**
 * 设置页专属搜索弹层：直接复用全局 CommandMenuView，但数据源严格限定在设置项与插件设置页内，
 * 不展示会话/项目/新建会话操作。
 */
export function SettingsSearchMenu(props: UseSettingsSearchModelArgs): JSX.Element {
	const model = useSettingsSearchModel(props);
	const inputRef = useRef<HTMLInputElement | null>(null);

	useEffect(() => {
		if (!model.open) return;
		if (inputRef.current) {
			inputRef.current.focus();
			return;
		}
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
			inputRef={inputRef}
			onQueryChange={model.onQueryChange}
			onHoverItem={model.onHoverItem}
			onActivateItem={model.onActivateItem}
			onClose={model.onClose}
		/>
	);
}
