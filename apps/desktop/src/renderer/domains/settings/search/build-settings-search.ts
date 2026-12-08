import { type CommandSearchMatch, matchCommandSearchEntry } from "@shared/lib/command-search-match";
import type { SettingsTab } from "@shared/store/atoms";
import type { CommandMenuGroupView, CommandMenuItemView } from "@vetta-org/theme-ui/overlays";
import {
	filterVisibleSettingsTabs,
	getSettingsSectionKeywordsKey,
	isSettingsSectionVisible,
	type RegisteredSettingsSection,
	SETTINGS_GROUPS,
	SETTINGS_SECTIONS,
	SETTINGS_TABS,
	type SettingsGroupId,
	type SettingsGroupLabelKey,
	type SettingsSearchKeywordsKey,
	type SettingsSectionId,
	type SettingsTabLabelKey,
	type SettingsTabVisibilityContext,
} from "../registry";

export type SettingsSearchLabelKey =
	| SettingsTabLabelKey
	| SettingsGroupLabelKey
	| NonNullable<RegisteredSettingsSection["titleKey"]>
	| SettingsSearchKeywordsKey;

export interface SettingsSearchExtensionInput {
	readonly key: string;
	readonly label: string;
	readonly icon: string;
	readonly pluginName?: string;
	readonly description?: string;
}

export type SettingsSearchAction =
	| { readonly kind: "openSection"; readonly tab: SettingsTab; readonly section: SettingsSectionId }
	| { readonly kind: "openTab"; readonly tab: SettingsTab }
	| { readonly kind: "openExtension"; readonly key: string };

export interface SettingsSearchEntry {
	readonly id: string;
	readonly groupKey: SettingsGroupId;
	readonly title: string;
	readonly subtitle?: string;
	readonly keywords?: readonly string[];
	readonly icon: string;
	readonly order: number;
	readonly action: SettingsSearchAction;
}

export interface BuildSettingsSearchEntriesInput {
	readonly visibility: SettingsTabVisibilityContext;
	readonly extensions?: readonly SettingsSearchExtensionInput[];
	readonly translate: (key: SettingsSearchLabelKey) => string;
}

export interface BuildSettingsSearchGroupsInput {
	readonly entries: readonly SettingsSearchEntry[];
	readonly tokens: readonly string[];
	readonly groupLabels: Readonly<Record<SettingsGroupId, string>>;
	readonly overflowLabel: (count: number) => string;
	readonly limit?: number;
}

export interface BuildSettingsSearchGroupsResult {
	readonly groups: readonly CommandMenuGroupView[];
	readonly orderedIds: readonly string[];
	readonly entryById: ReadonlyMap<string, SettingsSearchEntry>;
}

/** 空查询时每组最多展示几条速查入口；有查询词时放宽以便完整看到匹配结果。 */
const DEFAULT_EMPTY_GROUP_LIMIT = 6;
const DEFAULT_QUERY_GROUP_LIMIT = 12;

/**
 * 构建「仅包含设置项」的检索目录：
 * - 当前平台可见的设置分区（带所属标签副标题、分组名及中英文关键词别名）
 * - 「更多选项」下已安装的插件设置页
 *
 * 刻意不包含会话、项目、能力市场等非设置内容，确保设置搜索语义纯粹且零异步 IPC。
 */
export function buildSettingsSearchEntries({
	visibility,
	extensions = [],
	translate,
}: BuildSettingsSearchEntriesInput): SettingsSearchEntry[] {
	const visibleTabs = filterVisibleSettingsTabs(SETTINGS_TABS, visibility);
	const tabByKey = new Map(visibleTabs.map((tab) => [tab.key, tab]));
	const groupLabelKeyById = new Map(SETTINGS_GROUPS.map((group) => [group.id, group.labelKey]));

	const entries: SettingsSearchEntry[] = [];
	const tabsWithSections = new Set<SettingsTab>();

	for (const [index, section] of SETTINGS_SECTIONS.entries()) {
		if (section.tab === "mcp") continue;
		if (!isSettingsSectionVisible(section, visibility)) continue;
		const tab = tabByKey.get(section.tab);
		if (!tab) continue;

		tabsWithSections.add(tab.key);
		const titleKey: SettingsSearchLabelKey | undefined = section.titleKey;
		const keywordsKey = getSettingsSectionKeywordsKey(section.id);
		const rawKeywords = keywordsKey ? translate(keywordsKey) : undefined;
		const groupLabelKey = groupLabelKeyById.get(tab.group);
		const groupLabel = groupLabelKey ? translate(groupLabelKey) : undefined;

		const keywords: string[] = [];
		if (rawKeywords && rawKeywords !== keywordsKey) {
			keywords.push(...rawKeywords.split(/\s+/).filter(Boolean));
		}
		if (groupLabel) keywords.push(groupLabel);

		entries.push({
			id: `settings:${section.id}`,
			groupKey: tab.group,
			title: titleKey ? translate(titleKey) : section.title,
			subtitle: translate(tab.labelKey),
			...(keywords.length > 0 ? { keywords } : {}),
			icon: tab.icon,
			order: index,
			action: { kind: "openSection", tab: section.tab, section: section.id },
		});
	}

	let tailOrder = SETTINGS_SECTIONS.length;

	// 已安装插件的工作区页面（挂在「更多选项」下）纳入设置搜索。
	const extensionsTab = tabByKey.get("extensions");
	if (extensionsTab) {
		const extensionsTabLabel = translate(extensionsTab.labelKey);
		const extensionsGroupLabel = translate("groupExtensions");
		if (extensions.length > 0) {
			for (const ext of extensions) {
				const keywords = [ext.pluginName, ext.description, extensionsGroupLabel].filter((value): value is string =>
					Boolean(value?.trim()),
				);
				entries.push({
					id: `settings-ext:${ext.key}`,
					groupKey: "extensions",
					title: ext.label,
					subtitle: extensionsTabLabel,
					...(keywords.length > 0 ? { keywords } : {}),
					icon: ext.icon || extensionsTab.icon,
					order: tailOrder++,
					action: { kind: "openExtension", key: ext.key },
				});
			}
		} else if (!tabsWithSections.has("extensions")) {
			entries.push({
				id: "settings-tab:extensions",
				groupKey: "extensions",
				title: extensionsTabLabel,
				keywords: [extensionsGroupLabel],
				icon: extensionsTab.icon,
				order: tailOrder++,
				action: { kind: "openTab", tab: "extensions" },
			});
		}
	}

	return entries;
}

interface ScoredSettingsEntry {
	readonly entry: SettingsSearchEntry;
	readonly match: CommandSearchMatch;
}

function toItemView({ entry, match }: ScoredSettingsEntry): CommandMenuItemView {
	return {
		id: entry.id,
		title: entry.title,
		titleHighlights: match.titleHighlights,
		subtitle: entry.subtitle,
		subtitleHighlights: match.subtitleHighlights,
		icon: entry.icon,
	};
}

export function buildSettingsSearchGroups({
	entries,
	tokens,
	groupLabels,
	overflowLabel,
	limit,
}: BuildSettingsSearchGroupsInput): BuildSettingsSearchGroupsResult {
	const effectiveLimit = limit ?? (tokens.length > 0 ? DEFAULT_QUERY_GROUP_LIMIT : DEFAULT_EMPTY_GROUP_LIMIT);
	const byGroup = new Map<SettingsGroupId, ScoredSettingsEntry[]>();

	for (const entry of entries) {
		const match = matchCommandSearchEntry(entry, tokens);
		if (!match) continue;
		const bucket = byGroup.get(entry.groupKey) ?? [];
		bucket.push({ entry, match });
		byGroup.set(entry.groupKey, bucket);
	}

	const groups: CommandMenuGroupView[] = [];
	const orderedIds: string[] = [];
	const entryById = new Map<string, SettingsSearchEntry>();

	for (const group of SETTINGS_GROUPS) {
		const matched = byGroup.get(group.id) ?? [];
		if (matched.length === 0) continue;

		matched.sort((a, b) => b.match.score - a.match.score || a.entry.order - b.entry.order);
		const visible = matched.slice(0, effectiveLimit);
		const hidden = matched.length - visible.length;

		for (const scored of visible) {
			orderedIds.push(scored.entry.id);
			entryById.set(scored.entry.id, scored.entry);
		}

		groups.push({
			key: group.id,
			label: groupLabels[group.id],
			items: visible.map(toItemView),
			overflowLabel: hidden > 0 ? overflowLabel(hidden) : undefined,
		});
	}

	return { groups, orderedIds, entryById };
}
