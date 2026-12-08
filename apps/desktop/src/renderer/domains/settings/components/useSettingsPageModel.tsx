import { Button } from "@shared/components/ui/button";
import { useNarrowScreen } from "@shared/hooks/useNarrowScreen";
import { isMac, isWindows } from "@shared/lib/platform";
import { useShortcutScope } from "@shared/shortcuts";
import { pageHeaderLeftSlotAtom, pageHeaderTitleHiddenAtom, type SettingsTab } from "@shared/store/atoms";
import { useNavigate, useParams, useRouter, useSearch } from "@tanstack/react-router";
import { useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { parseWorkspaceViewRef, workspaceViewNavKey } from "../../plugins/runtime/workspace-view-registry";
import {
	filterVisibleSettingsTabs,
	findSettingsSection,
	getSettingsTabGroup,
	SETTINGS_GROUPS,
	SETTINGS_TABS,
	type SettingsGroupId,
	type SettingsSectionId,
} from "../registry";
import { SETTINGS_SEARCH_SHORTCUT } from "../search/useSettingsSearchModel";
import type { SettingsNavigationGroup, SettingsNavigationItem, SettingsPageModel } from "./types";
import { useExtensionsSettingsModel } from "./useExtensionsSettingsModel";

const COLLAPSED_GROUPS_STORAGE_KEY = "vetta-settings-collapsed-groups";
const SECTION_WAIT_TIMEOUT_MS = 2500;
const VALID_GROUP_IDS = new Set<string>(SETTINGS_GROUPS.map((group) => group.id));

function loadCollapsedGroups(): SettingsGroupId[] {
	try {
		const raw = localStorage.getItem(COLLAPSED_GROUPS_STORAGE_KEY);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter((item): item is SettingsGroupId => typeof item === "string" && VALID_GROUP_IDS.has(item));
	} catch {
		return [];
	}
}

function saveCollapsedGroups(groups: readonly SettingsGroupId[]): void {
	try {
		localStorage.setItem(COLLAPSED_GROUPS_STORAGE_KEY, JSON.stringify(groups));
	} catch {
		// 存储配额或隐私模式异常不影响导航交互。
	}
}

export function useSettingsPageModel(): SettingsPageModel {
	const { t } = useTranslation("settings");
	const { t: tCommon } = useTranslation("common");
	const { tab: rawTab } = useParams({ strict: false }) as { tab?: string };
	const search = useSearch({ strict: false }) as Record<string, unknown>;
	const navigate = useNavigate();
	const router = useRouter();
	const setHeaderTitleHidden = useSetAtom(pageHeaderTitleHiddenAtom);
	const setHeaderLeftSlot = useSetAtom(pageHeaderLeftSlotAtom);
	const narrow = useNarrowScreen(1000);
	const [searchOpen, setSearchOpen] = useState(false);
	const [collapsedGroupIds, setCollapsedGroupIds] = useState<SettingsGroupId[]>(() => loadCollapsedGroups());
	const lastHighlightedRef = useRef<HTMLElement | null>(null);

	useEffect(() => {
		setHeaderTitleHidden(true);
		return () => setHeaderTitleHidden(false);
	}, [setHeaderTitleHidden]);

	useEffect(() => {
		const back = tCommon("actions.back");
		setHeaderLeftSlot(
			<Button
				variant="ghost"
				size="icon-sm"
				title={back}
				aria-label={back}
				onClick={() => router.history.back()}
			>
				<span className="icon-[mdi--arrow-left] h-4 w-4" />
			</Button>,
		);
		return () => setHeaderLeftSlot(null);
	}, [setHeaderLeftSlot, router, tCommon]);

	useShortcutScope({
		id: "surface:settings-search",
		kind: "surface",
		active: !searchOpen,
		exclusive: false,
		bindings: useMemo(
			() => [{ key: SETTINGS_SEARCH_SHORTCUT, run: () => setSearchOpen(true), when: "always" }],
			[],
		),
	});

	const visibleTabRegistrations = useMemo(
		() => filterVisibleSettingsTabs(SETTINGS_TABS, { isMac, isWindows }),
		[],
	);
	const validTabKeys = useMemo(
		() => new Set(visibleTabRegistrations.map((tab) => tab.key)),
		[visibleTabRegistrations],
	);
	const activeTab: SettingsTab =
		rawTab && validTabKeys.has(rawTab as SettingsTab) ? (rawTab as SettingsTab) : "general";

	const expandGroupForTab = useCallback((tab: SettingsTab) => {
		const group = getSettingsTabGroup(tab);
		if (!group) return;
		setCollapsedGroupIds((current) => {
			if (!current.includes(group)) return current;
			const next = current.filter((id) => id !== group);
			saveCollapsedGroups(next);
			return next;
		});
	}, []);

	const sectionId = getTargetSectionId(search);
	/** 设置壳内嵌打开的插件工作区视图；只有「更多选项」标签下才有意义。 */
	const embeddedView = useMemo(() => {
		const raw = typeof search.view === "string" ? search.view : undefined;
		return raw && activeTab === "extensions" ? (parseWorkspaceViewRef(raw) ?? undefined) : undefined;
	}, [activeTab, search.view]);
	const navigationNonce = typeof search.nav === "string" ? search.nav : undefined;
	const targetSection = sectionId ? findSettingsSection(sectionId) : undefined;

	// 停在某个分组下的页面（含跨 Tab、同 Tab 搜索或深链跳入）时，确保所属分组自动展开；
	// 仅在目标页或导航事件变化时触发，不干扰用户手动折叠。
	useEffect(() => {
		expandGroupForTab(activeTab);
	}, [activeTab, expandGroupForTab, navigationNonce, targetSection?.id]);

	// MCP 已并入能力页（ADR-0049）；旧 /settings/mcp 与 mcp-* section 深链重定向过去。
	useEffect(() => {
		if (rawTab === "mcp" || targetSection?.tab === "mcp") {
			void navigate({ to: "/abilities", replace: true });
		}
	}, [navigate, rawTab, targetSection]);

	useEffect(() => {
		if (!targetSection || targetSection.tab === activeTab || !validTabKeys.has(targetSection.tab)) {
			return;
		}
		if (targetSection.tab === "mcp") return;
		void navigate({
			to: "/settings/$tab",
			params: { tab: targetSection.tab },
			search: { section: targetSection.id, ...(navigationNonce ? { nav: navigationNonce } : {}) },
		});
	}, [activeTab, navigate, navigationNonce, targetSection, validTabKeys]);

	// 跨 Tab 搜索/深链跳转时，子页是 React.lazy 懒加载的；如果初次查询 DOM 尚未挂载，
	// 用带超时的 MutationObserver 等它挂载后立刻滚动定位并触发呼吸高亮。
	useEffect(() => {
		if (!targetSection || targetSection.tab !== activeTab) return;

		let cancelled = false;
		let breatheTimer: ReturnType<typeof setTimeout> | undefined;
		let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
		let waitTimeout: ReturnType<typeof setTimeout> | undefined;
		let observer: MutationObserver | undefined;

		const highlightElement = (element: HTMLElement) => {
			if (cancelled) return;
			observer?.disconnect();
			observer = undefined;
			if (waitTimeout) clearTimeout(waitTimeout);

			if (lastHighlightedRef.current) {
				lastHighlightedRef.current.classList.remove("setting-section-breathe");
			}

			element.scrollIntoView?.({ behavior: "smooth", block: "center" });

			const target =
				document.querySelector<HTMLElement>(`[data-setting-section-highlight-target="${targetSection.id}"]`) ??
				(element.closest(".mb-6") as HTMLElement | null) ??
				element;
			lastHighlightedRef.current = target;

			breatheTimer = setTimeout(() => {
				if (!cancelled) target.classList.add("setting-section-breathe");
			}, 350);
			cleanupTimer = setTimeout(() => {
				target.classList.remove("setting-section-breathe");
				if (lastHighlightedRef.current === target) lastHighlightedRef.current = null;
			}, 3950);
		};

		const existing = document.getElementById(targetSection.id);
		if (existing) {
			highlightElement(existing);
		} else if (typeof MutationObserver !== "undefined" && document.body) {
			observer = new MutationObserver(() => {
				const found = document.getElementById(targetSection.id);
				if (found) highlightElement(found);
			});
			observer.observe(document.body, { childList: true, subtree: true });
			waitTimeout = setTimeout(() => {
				observer?.disconnect();
				observer = undefined;
			}, SECTION_WAIT_TIMEOUT_MS);
		}

		return () => {
			cancelled = true;
			observer?.disconnect();
			if (waitTimeout) clearTimeout(waitTimeout);
			if (breatheTimer) clearTimeout(breatheTimer);
			if (cleanupTimer) clearTimeout(cleanupTimer);
			if (lastHighlightedRef.current) {
				lastHighlightedRef.current.classList.remove("setting-section-breathe");
				lastHighlightedRef.current = null;
			}
		};
	}, [activeTab, navigationNonce, targetSection]);

	const toNavigationItem = useCallback(
		(tab: (typeof visibleTabRegistrations)[number]): SettingsNavigationItem => {
			const label = t(tab.labelKey);
			return {
				beta: tab.beta,
				icon: tab.icon,
				key: tab.key,
				label,
				title: narrow ? label : undefined,
			};
		},
		[narrow, t],
	);
	// 「更多选项」标签可以就地展开成插件页面清单，省掉一次进页面再选的往返。
	const extensionEntries = useExtensionsSettingsModel().entries;
	const extensionsByKey = useMemo(
		() => new Map(extensionEntries.map((entry) => [entry.key, entry])),
		[extensionEntries],
	);
	const tabs = useMemo<readonly SettingsNavigationItem[]>(
		() =>
			visibleTabRegistrations.map((tab) => {
				const item = toNavigationItem(tab);
				if (tab.key !== "extensions" || extensionEntries.length === 0) return item;
				return {
					...item,
					children: extensionEntries.map((entry) => ({
						key: entry.key,
						label: entry.label,
						icon: entry.icon,
						...(entry.iconUrl ? { iconUrl: entry.iconUrl } : {}),
						title: entry.description || entry.pluginName,
					})),
				};
			}),
		[extensionEntries, toNavigationItem, visibleTabRegistrations],
	);

	const groups = useMemo<readonly SettingsNavigationGroup[]>(() => {
		const tabItemByKey = new Map(tabs.map((item) => [item.key, item]));
		const grouped: SettingsNavigationGroup[] = [];
		for (const group of SETTINGS_GROUPS) {
			const groupTabs = visibleTabRegistrations
				.filter((tab) => tab.group === group.id)
				.flatMap((tab) => {
					const item = tabItemByKey.get(tab.key);
					return item ? [item] : [];
				});
			if (groupTabs.length === 0) continue;
			grouped.push({
				id: group.id,
				label: t(group.labelKey),
				...(group.standalone ? { standalone: true } : {}),
				tabs: groupTabs,
			});
		}
		return grouped;
	}, [t, tabs, visibleTabRegistrations]);

	const onToggleGroup = useCallback((groupId: string) => {
		if (!VALID_GROUP_IDS.has(groupId)) return;
		const id = groupId as SettingsGroupId;
		setCollapsedGroupIds((current) => {
			const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
			saveCollapsedGroups(next);
			return next;
		});
	}, []);

	const onSelectTab = useCallback(
		(tab: SettingsTab) => {
			expandGroupForTab(tab);
			// 显式落到标签本身：从内嵌的插件视图切回设置项时要把 `view` 清掉。
			void navigate({ to: "/settings/$tab", params: { tab }, search: {} });
		},
		[expandGroupForTab, navigate],
	);

	const onSelectSection = useCallback(
		(tab: SettingsTab, section: SettingsSectionId) => {
			expandGroupForTab(tab);
			void navigate({
				to: "/settings/$tab",
				params: { tab },
				search: { section, nav: String(Date.now()) },
			});
		},
		[expandGroupForTab, navigate],
	);

	const searchExtensions = useMemo(
		() =>
			extensionEntries.map((entry) => ({
				key: entry.key,
				label: entry.label,
				icon: entry.icon,
				pluginName: entry.pluginName,
				description: entry.description,
			})),
		[extensionEntries],
	);

	return {
		activeTab,
		embeddedView,
		onSelectNavigationChild: (key) => extensionsByKey.get(key)?.open(),
		activeNavigationChildKey: embeddedView
			? workspaceViewNavKey(embeddedView.pluginId, embeddedView.viewId)
			: undefined,
		onCloseEmbeddedView: () => {
			void navigate({ to: "/settings/$tab", params: { tab: "extensions" }, search: {} });
		},
		betaBadgeLabel: t("betaBadge"),
		narrow,
		onSelectTab,
		onSelectSection,
		tabs,
		groups,
		collapsedGroupIds,
		onToggleGroup,
		searchOpen,
		searchTriggerLabel: t("settingsSearch.trigger"),
		searchShortcut: SETTINGS_SEARCH_SHORTCUT,
		onOpenSearch: () => setSearchOpen(true),
		onCloseSearch: () => setSearchOpen(false),
		searchExtensions,
		title: t("title"),
	};
}

function getTargetSectionId(search: Record<string, unknown>): string | undefined {
	if (typeof search.section === "string") return search.section;
	if (typeof search.h2 === "string") return search.h2;
	return undefined;
}
