import { tokenizeCommandSearchQuery } from "@shared/lib/command-search-match";
import { isMac, isWindows } from "@shared/lib/platform";
import { useShortcutScope } from "@shared/shortcuts";
import type { SettingsTab } from "@shared/store/atoms";
import type { CommandMenuGroupView, CommandMenuViewLabels } from "@vetta-org/theme-ui/overlays";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { prefetchSettingsTab } from "../components/settings-tab-loaders";
import type { SettingsGroupId, SettingsSectionId } from "../registry";
import {
	buildSettingsSearchEntries,
	buildSettingsSearchGroups,
	type SettingsSearchAction,
	type SettingsSearchExtensionInput,
} from "./build-settings-search";

export const SETTINGS_SEARCH_SHORTCUT = "mod+f";

export interface UseSettingsSearchModelArgs {
	readonly open: boolean;
	readonly onClose: () => void;
	readonly extensions: readonly SettingsSearchExtensionInput[];
	readonly onSelectSection: (tab: SettingsTab, section: SettingsSectionId) => void;
	readonly onSelectTab: (tab: SettingsTab) => void;
	readonly onSelectExtension: (key: string) => void;
}

export interface SettingsSearchModel {
	readonly open: boolean;
	readonly query: string;
	readonly groups: readonly CommandMenuGroupView[];
	readonly selectedId: string | null;
	readonly labels: CommandMenuViewLabels;
	readonly toggleShortcut: string;
	readonly onQueryChange: (value: string) => void;
	readonly onHoverItem: (id: string) => void;
	readonly onActivateItem: (id: string) => void;
	readonly onClose: () => void;
}

export function useSettingsSearchModel({
	open,
	onClose,
	extensions,
	onSelectSection,
	onSelectTab,
	onSelectExtension,
}: UseSettingsSearchModelArgs): SettingsSearchModel {
	const { t } = useTranslation("settings");
	const [query, setQuery] = useState("");
	const deferredQuery = useDeferredValue(query);

	const entries = useMemo(
		() =>
			open
				? buildSettingsSearchEntries({
						visibility: { isMac, isWindows },
						extensions,
						translate: (key) => t(key),
					})
				: [],
		[open, extensions, t],
	);

	const groupLabels = useMemo<Readonly<Record<SettingsGroupId, string>>>(
		() => ({
			general: t("groupGeneral"),
			ai: t("groupAi"),
			workspace: t("groupWorkspace"),
			connectivity: t("groupConnectivity"),
			system: t("groupSystem"),
			extensions: t("groupExtensions"),
		}),
		[t],
	);

	const tokens = useMemo(() => tokenizeCommandSearchQuery(deferredQuery), [deferredQuery]);

	const { groups, orderedIds, entryById } = useMemo(
		() =>
			buildSettingsSearchGroups({
				entries,
				tokens,
				groupLabels,
				overflowLabel: (count) => t("settingsSearch.overflow", { count }),
			}),
		[entries, tokens, groupLabels, t],
	);

	const [selectedId, setSelectedId] = useState<string | null>(null);

	useEffect(() => {
		setSelectedId((current) => {
			if (current && orderedIds.includes(current)) return current;
			return orderedIds[0] ?? null;
		});
	}, [orderedIds]);

	// 选中某设置项时提前预取该页懒加载包，按回车跳转无白屏等待。
	useEffect(() => {
		if (!open || !selectedId) return;
		const entry = entryById.get(selectedId);
		if (!entry) return;
		if (entry.action.kind === "openSection" || entry.action.kind === "openTab") {
			prefetchSettingsTab(entry.action.tab);
		}
	}, [entryById, open, selectedId]);

	const close = useCallback(() => {
		onClose();
		setQuery("");
		setSelectedId(null);
	}, [onClose]);

	const runAction = useCallback(
		(action: SettingsSearchAction) => {
			switch (action.kind) {
				case "openSection":
					onSelectSection(action.tab, action.section);
					return;
				case "openTab":
					onSelectTab(action.tab);
					return;
				case "openExtension":
					onSelectExtension(action.key);
					return;
			}
		},
		[onSelectExtension, onSelectSection, onSelectTab],
	);

	const activate = useCallback(
		(id: string) => {
			const entry = entryById.get(id);
			if (!entry) return;
			close();
			runAction(entry.action);
		},
		[close, entryById, runAction],
	);

	const move = useCallback(
		(delta: number) => {
			setSelectedId((current) => {
				if (orderedIds.length === 0) return null;
				const index = current ? orderedIds.indexOf(current) : -1;
				const next = Math.min(Math.max(index + delta, 0), orderedIds.length - 1);
				return orderedIds[next];
			});
		},
		[orderedIds],
	);

	const selectedIdRef = useRef(selectedId);
	selectedIdRef.current = selectedId;

	useShortcutScope({
		id: "overlay:settings-search",
		kind: "overlay",
		active: open,
		exclusive: true,
		bindings: useMemo(
			() => [
				{ key: "arrowdown", run: () => move(1) },
				{ key: "arrowup", run: () => move(-1) },
				// 仅在搜索输入框内接管 Enter 激活当前高亮项；聚焦到关闭按钮或其他结果按钮时保留原生 Enter 激活。
				{ key: "enter", when: "editable", run: () => selectedIdRef.current && activate(selectedIdRef.current) },
				{ key: "escape", run: () => close() },
				{ key: SETTINGS_SEARCH_SHORTCUT, run: () => close() },
			],
			[activate, close, move],
		),
	});

	const labels = useMemo<CommandMenuViewLabels>(
		() => ({
			placeholder: t("settingsSearch.placeholder"),
			empty: t("settingsSearch.empty"),
			emptyHint: t("settingsSearch.emptyHint"),
			loading: t("settingsSearch.loading"),
			title: t("settingsSearch.title"),
			actionsLabel: t("settingsSearch.actionsLabel"),
			newSession: "",
			hintSelect: t("settingsSearch.hintSelect"),
			hintClose: t("settingsSearch.hintClose"),
		}),
		[t],
	);

	// 退场动画期间沿用关闭前最后一次分组，避免淡出时闪空态。
	const lastOpenGroupsRef = useRef(groups);
	if (open) lastOpenGroupsRef.current = groups;

	return {
		open,
		query,
		groups: open ? groups : lastOpenGroupsRef.current,
		selectedId,
		labels,
		toggleShortcut: SETTINGS_SEARCH_SHORTCUT,
		onQueryChange: setQuery,
		onHoverItem: setSelectedId,
		onActivateItem: activate,
		onClose: close,
	};
}
