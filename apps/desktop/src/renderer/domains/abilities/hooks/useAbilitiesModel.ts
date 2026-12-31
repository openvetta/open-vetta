/**
 * 能力页统一模型：数据源（useAbilityData）+ 操作层（useAbilityActions）+ 搜索过滤。
 * 五种 type 共用同一份条目集合，列表页与详情页都从这里取。
 */
import type { MarketplaceCategory } from "@preload/api";
import { abilityUpdateCountAtom } from "@shared/store/ability-updates-atoms";
import { useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePluginTextResolver } from "../../plugins/runtime/plugin-i18n";
import { useMcpSettingsModel } from "../../settings/components/useMcpSettingsModel";
import {
	countAbilitiesByType,
	filterAbilityCatalog,
	isAbilityListedInDiscover,
	listAbilityCategories,
	queryAbilityCatalog,
} from "../lib/ability-catalog-query";
import { localizeMarketAbility } from "../lib/ability-presentation";
import { assembleAbilityItems } from "../lib/assemble-ability-items";
import type { LocalAbilityState } from "../lib/build-ability-items";
import { groupAbilities, groupPersonalAbilities } from "../lib/group-abilities";
import {
	type AbilitiesModel,
	type AbilityBannerIcon,
	type AbilityFilter,
	type AbilityGroup,
	type AbilityItem,
	type AbilityScope,
	EMPTY_ABILITY_FILTER,
} from "../types";
import { useAbilityActions } from "./useAbilityActions";
import { useAbilityBatchUpdate } from "./useAbilityBatchUpdate";
import { useAbilityData } from "./useAbilityData";

/** 垫底的那一组先露出的数量，以及每次「加载更多」追加的数量。 */
const INITIAL_LIMIT = 24;
const LIMIT_STEP = 60;

export interface UseAbilitiesModelOptions {
	/** 深链带进来的搜索词初值；只播种一次，之后由页面状态接管。 */
	readonly initialSearchQuery?: string;
	/** 深链指定的落地分区；缺省仍是「发现」。 */
	readonly initialScope?: AbilityScope;
}

export function useAbilitiesModel(options: UseAbilitiesModelOptions = {}): AbilitiesModel {
	const { t, i18n } = useTranslation("settings");
	const [scope, setScope] = useState<AbilityScope>(options.initialScope ?? "discover");
	const [searchQuery, setSearchQuery] = useState(options.initialSearchQuery ?? "");
	const [filter, setFilter] = useState<AbilityFilter>(EMPTY_ABILITY_FILTER);
	const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
	const [limit, setLimit] = useState(INITIAL_LIMIT);

	const data = useAbilityData();
	const trPlugin = usePluginTextResolver();
	// 引导弹窗里完成的安装不走 useAbilityActions，台账要由 mcp 模型回调刷新，
	// 否则卡片继续显示「添加」，再点一次就会装出第二个同名 server。
	const mcp = useMcpSettingsModel({ onAbilityLedgerChanged: data.refresh });
	const actions = useAbilityActions({
		mcp,
		refresh: data.refresh,
		refreshLocalInstallState: data.refreshLocalInstallState,
	});

	const localState = useMemo<LocalAbilityState>(
		() => ({
			ledger: data.ledger,
			mcpSetupStatus: data.mcpSetupStatus,
			skillManifest: data.skillManifest,
			localSkills: data.localSkills,
			swarmSkillColors: data.swarmSkillColors,
			plugins: data.plugins,
			mcpConfig: mcp.config,
			oauthAuthByName: mcp.oauthAuthByName,
			busyIds: actions.busyIds,
			githubUpdates: data.githubUpdates,
		}),
		[
			actions.busyIds,
			data.githubUpdates,
			data.ledger,
			data.localSkills,
			data.mcpSetupStatus,
			data.plugins,
			data.skillManifest,
			data.swarmSkillColors,
			mcp.config,
			mcp.oauthAuthByName,
		],
	);

	// 市场行先按界面语言归一（name / description / tags 取 detail.i18n[locale] 覆盖），
	// 再喂给组装函数：卡片、搜索词、分组、详情页头部由此一并跟随语言。
	const market = useMemo(
		() => data.market.map((entry) => localizeMarketAbility(entry, i18n.language)),
		[data.market, i18n.language],
	);

	// 目录组装（全量遍历）只依赖数据；安装进度每秒多次更新，不能让它触发整库重算。
	const baseItems = useMemo<AbilityItem[]>(() => {
		return assembleAbilityItems({
			market,
			local: localState,
			presentations: data.localPresentations,
			t,
			trPlugin,
		});
	}, [market, localState, t, trPlugin, data.localPresentations]);

	// 叠加操作状态时复用未变化条目的引用，让 memo 过的卡片在别项安装时不重渲染。
	const overlayCache = useRef(
		new Map<string, { base: AbilityItem; operation: unknown; progress: unknown; item: AbilityItem }>(),
	);
	const allItems = useMemo<AbilityItem[]>(() => {
		const prev = overlayCache.current;
		const next = new Map<string, { base: AbilityItem; operation: unknown; progress: unknown; item: AbilityItem }>();
		const result = baseItems.map((base) => {
			const operation = actions.operationById.get(base.id);
			const progress = actions.operationProgressById.get(base.id);
			const hit = prev.get(base.id);
			const item =
				hit && hit.base === base && hit.operation === operation && hit.progress === progress
					? hit.item
					: { ...base, operation, operationProgress: progress };
			next.set(base.id, { base, operation, progress, item });
			return item;
		});
		overlayCache.current = next;
		return result;
	}, [baseItems, actions.operationById, actions.operationProgressById]);

	// 能力页的目录最新：更新完一项，侧边栏的角标马上跟着减。市场目录到齐前不写，免得先闪成 0。
	const setUpdateCount = useSetAtom(abilityUpdateCountAtom);
	const batchUpdate = useAbilityBatchUpdate(baseItems, actions);
	const updateCount = batchUpdate.availableCount;
	const catalogReady = !data.loading && data.marketplaceCatalog.snapshots.length > 0;
	useEffect(() => {
		if (catalogReady) setUpdateCount(updateCount);
	}, [catalogReady, setUpdateCount, updateCount]);

	const changeScope = useCallback((nextScope: AbilityScope) => {
		setScope(nextScope);
		// 「个人」没有来源维度：切换分区时清掉来源，类型筛选跨分区保留。
		setFilter((current) => (current.provenance === "all" ? current : { ...current, provenance: "all" }));
		setLimit(INITIAL_LIMIT);
	}, []);
	const changeSearchQuery = useCallback((value: string) => {
		setSearchQuery(value);
		setLimit(INITIAL_LIMIT);
	}, []);
	const changeFilter = useCallback((next: AbilityFilter) => {
		setFilter(next);
		setLimit(INITIAL_LIMIT);
	}, []);

	const changeCategory = useCallback((next: string | null) => {
		setSelectedCategory(next);
		setLimit(INITIAL_LIMIT);
	}, []);

	const isPersonal = scope === "mine" || scope === "personal";
	// 不看搜索词与筛选：标签栏不能因为它们增减或换位。
	const categories = useMemo<MarketplaceCategory[]>(
		() => (isPersonal ? [] : listAbilityCategories(filterAbilityCatalog(allItems, { scope }))),
		[allItems, isPersonal, scope],
	);
	// 分类随来源停用而消失、或切到「个人」时按全部处理；切回来仍是原来那个标签。
	const activeCategory = categories.find(({ id }) => id === selectedCategory);
	const category = activeCategory?.id ?? null;

	// 类型计数不受类型筛选本身影响，否则勾掉一个类型后它的数量就归零、无从判断要不要再勾回来。
	const typeCounts = useMemo(
		() =>
			countAbilitiesByType(
				filterAbilityCatalog(allItems, {
					scope,
					keyword: searchQuery,
					category,
					provenance: filter.provenance,
				}),
			),
		[allItems, scope, searchQuery, category, filter.provenance],
	);

	const catalogPage = useMemo(
		() =>
			queryAbilityCatalog(allItems, {
				scope,
				keyword: searchQuery,
				types: filter.types,
				category,
				provenance: filter.provenance,
				limit,
			}),
		[allItems, scope, searchQuery, filter, category, limit],
	);
	const { items, hiddenCount } = catalogPage;

	const groups = useMemo<AbilityGroup[]>(
		() =>
			isPersonal ? groupPersonalAbilities(items, hiddenCount) : groupAbilities(items, hiddenCount, activeCategory),
		[items, hiddenCount, isPersonal, activeCategory],
	);

	const bannerIcons = useMemo<AbilityBannerIcon[]>(
		() =>
			allItems
				.filter((item) => item.fromMarket && isAbilityListedInDiscover(item))
				.map((item) => ({
					id: item.id,
					type: item.type,
					icon: item.icon,
					title: item.title,
					description: item.description,
				})),
		[allItems],
	);

	const findById = useCallback(
		(id: string) => {
			const exact = allItems.find((item) => item.id === id);
			if (exact) return exact;
			const separator = id.indexOf(":");
			if (separator < 1) return null;
			const type = id.slice(0, separator);
			const slug = id.slice(separator + 1);
			const legacyMatches = allItems.filter((item) => item.type === type && item.slug === slug);
			return (
				legacyMatches.find((item) => item.installed) ??
				legacyMatches.find((item) => item.catalogSource.kind === "server") ??
				legacyMatches[0] ??
				null
			);
		},
		[allItems],
	);

	const errors = useMemo(
		() => Array.from(new Set([data.error, actions.error].filter((value): value is string => Boolean(value)))),
		[actions.error, data.error],
	);
	const detailErrors = useMemo(() => (actions.error ? [actions.error] : []), [actions.error]);

	return {
		scope,
		setScope: changeScope,
		searchQuery,
		setSearchQuery: changeSearchQuery,
		filter,
		setFilter: changeFilter,
		typeCounts,
		categories,
		category,
		setCategory: changeCategory,
		items,
		loadMore: () => setLimit((current) => current + LIMIT_STEP),
		groups,
		allItems,
		bannerIcons,
		// mcpConfig 缺省时 buildMcpAbilities 按空表处理，不必再挡整表转圈。
		loading: data.loading,
		refreshing: data.refreshing,
		errors,
		detailErrors,
		importing: actions.importing,
		mcp,
		findById,
		refresh: data.refresh,
		refreshLocalInstallState: data.refreshLocalInstallState,
		install: actions.install,
		batchUpdate,
		installBundleMembers: actions.installBundleMembers,
		uninstall: actions.uninstall,
		toggle: actions.toggle,
		makeSwarmSkill: actions.makeSwarmSkill,
		setup: (item) => {
			// 安装后步骤（扫码登录等）不在客户端完成，只能把做法讲清楚。
			if (item.postInstallSetup) {
				actions.promptMcpSetup(item);
				return;
			}
			if (item.canConfigure && item.preset) {
				mcp.onConfigureBuiltinSecrets(item.serverName, item.preset);
				return;
			}
			if (item.usesOAuth && !item.authorized) void mcp.onAuthorizeOAuth(item.serverName);
		},
		configure: (item) => {
			// 声明了安装后步骤的能力，「配置」就是去完成那一步（扫码），
			// 可选参数留给「编辑配置」，不要再把用户送进一个与登录无关的凭证表单。
			if (item.postInstallSetup) {
				actions.promptMcpSetup(item);
				return;
			}
			mcp.onConfigureBuiltinSecrets(item.serverName, item.preset);
		},
		edit: (item) => mcp.onToggleEditServer(item.serverName),
		revokeAuthorization: (item) => {
			void mcp.onRevokeOAuth(item.serverName);
		},
		setPluginPermission: actions.setPluginPermission,
		applyPluginSetup: async (item, next) => {
			await actions.applyPluginSetup(item, next);
			batchUpdate.markSetupApplied(item.id);
		},
		setPluginCommand: actions.setPluginCommand,
		reloadPlugin: actions.reloadPlugin,
		uninstallBundleMembers: actions.uninstallMembers,
		importSkillArchive: actions.importSkillArchive,
		importPluginArchive: actions.importPluginArchive,
		sharePlugin: actions.sharePlugin,
		addMarketplaceSource: data.addMarketplaceSource,
		updateMarketplaceSource: data.updateMarketplaceSource,
		removeMarketplaceSource: data.removeMarketplaceSource,
		clearMarketplaceSourceCredential: data.clearMarketplaceSourceCredential,
		marketplaceSources: data.marketplaceSources,
		marketplaceCatalog: data.marketplaceCatalog,
		refreshMarketplaceSource: data.refreshMarketplaceSource,
		startAddManualMcp: () => mcp.onStartAddServer(),
		permissionPromptSlug: actions.permissionPromptSlug,
		pendingPluginSetup: actions.pendingPluginSetup,
		dismissPermissionPrompt: actions.dismissPermissionPrompt,
		setupPromptId: actions.setupPromptId,
		dismissSetupPrompt: actions.dismissSetupPrompt,
	};
}
