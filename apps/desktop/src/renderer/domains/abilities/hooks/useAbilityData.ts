/**
 * 能力页的原始数据源：市场行 + 安装台账 + 三条安装轨道的本地状态。
 * 只负责取数与刷新，条目组装在 lib/build-ability-items.ts。
 *
 * 首屏策略：本地安装态就绪即结束 loading（列表可出内置/已装项），
 * GitHub 开放市场在后台合并，避免网络把整表挡住转圈。
 */
import type {
	AbilityLedger,
	AddMarketplaceSourceInput,
	InstalledPlugin,
	InstalledSkill,
	LocalAbilityPresentations,
	MarketplaceSource,
	OpenMarketplaceCatalog,
	SkillInfo,
	UpdateMarketplaceSourceInput,
} from "@preload/api";
import { i18n } from "@shared/i18n";
import type { MarketAbility } from "@shared/lib/api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getOpenMarketplaceLoadState, shouldReportAbilityLoadFailure } from "../lib/ability-load-policy";
import { isReadonlyLocalSkillSource } from "../lib/local-skill-source-policy";
import { mergeAbilityCatalogs } from "../lib/merge-ability-catalogs";
import { useOpenMarketplaceData } from "./useOpenMarketplaceData";

export interface AbilityData {
	market: MarketAbility[];
	/** 已配置的 GitHub 市场来源（含内置默认源）。 */
	marketplaceSources: MarketplaceSource[];
	marketplaceCatalog: OpenMarketplaceCatalog;
	refreshMarketplaceSource: (id: string) => Promise<void>;
	ledger: AbilityLedger;
	/** 声明了安装后步骤的市场 MCP → 是否已完成，键为 `<sourceId>:<slug>`。 */
	mcpSetupStatus: Record<string, boolean>;
	skillManifest: Record<string, InstalledSkill>;
	/** 通用 Agent / 内置 skill（只读展示）。 */
	localSkills: SkillInfo[];
	/** 蜂巢技能名 → 色板序号；用户自建的蜂巢技能只在本地清单里，要靠它认出来。 */
	swarmSkillColors: Readonly<Record<string, number>>;
	plugins: InstalledPlugin[];
	localPresentations: LocalAbilityPresentations;
	loading: boolean;
	refreshing: boolean;
	error: string | null;
	refresh: () => void;
	/** 安装完成后的轻量刷新：只读取本地安装态，不触发市场网络同步。 */
	refreshLocalInstallState: () => Promise<void>;
	addMarketplaceSource: (input: AddMarketplaceSourceInput) => Promise<void>;
	updateMarketplaceSource: (id: string, input: UpdateMarketplaceSourceInput) => Promise<void>;
	removeMarketplaceSource: (id: string) => Promise<void>;
	clearMarketplaceSourceCredential: (id: string) => Promise<void>;
}

export function useAbilityData(): AbilityData {
	const open = useOpenMarketplaceData();
	const loadOpen = open.load;
	const [ledger, setLedger] = useState<AbilityLedger>({});
	const [skillManifest, setSkillManifest] = useState<Record<string, InstalledSkill>>({});
	const [localSkills, setLocalSkills] = useState<SkillInfo[]>([]);
	const [swarmSkillColors, setSwarmSkillColors] = useState<Readonly<Record<string, number>>>({});
	const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);
	const [mcpSetupStatus, setMcpSetupStatus] = useState<Record<string, boolean>>({});
	const [localPresentations, setLocalPresentations] = useState<LocalAbilityPresentations>({});
	const [loading, setLoading] = useState(true);
	const [refreshing, setRefreshing] = useState(false);
	const [localFailed, setLocalFailed] = useState(false);
	const loadGenerationRef = useRef(0);

	const loadLocalState = useCallback(async () => {
		return Promise.all([
			window.vetta.abilities.getLedger(),
			window.vetta.abilities.listLocalPresentations(),
			window.vetta.skills.getMarketManifest(),
			window.vetta.skills.list(),
			// 能力市场不按工作模式过滤：另一模式下已装的插件仍要出现在「我的」。
			window.vetta.plugins.listAll(),
			window.vetta.abilities.getOpenMcpSetupStatus(),
		]);
	}, []);

	const applyLocalState = useCallback((value: Awaited<ReturnType<typeof loadLocalState>>) => {
		const [nextLedger, presentations, manifest, skills, installedPlugins, setupStatus] = value;
		setLocalFailed(false);
		setLedger(nextLedger);
		setLocalPresentations(presentations);
		setSkillManifest(manifest);
		// 插件技能一般只在插件详情里出现；带蜂巢标记的要进「蜂巢技能」栏，一并留下。
		setLocalSkills(
			skills.filter(
				(skill) => isReadonlyLocalSkillSource(skill.source) || (skill.source === "plugin" && skill.swarm),
			),
		);
		setSwarmSkillColors(
			Object.fromEntries(skills.flatMap((skill) => (skill.swarm ? [[skill.name, skill.swarm.color]] : []))),
		);
		setPlugins(installedPlugins);
		setMcpSetupStatus(setupStatus);
	}, []);

	const load = useCallback(
		(forceOpenMarketplaceRefresh: boolean) => {
			const generation = ++loadGenerationRef.current;
			setRefreshing(true);

			const local = loadLocalState();
			const openResultPromise = loadOpen(forceOpenMarketplaceRefresh);

			// 本地态先落地并结束列表转圈；市场两条在后台合并。
			void local
				.then((value) => {
					if (generation !== loadGenerationRef.current) return;
					applyLocalState(value);
				})
				.catch((reason) => {
					if (generation !== loadGenerationRef.current) return;
					setLocalFailed(true);
					console.warn("Ability local state load failed", reason);
				})
				.finally(() => {
					if (generation !== loadGenerationRef.current) return;
					setLoading(false);
				});

			void Promise.allSettled([local, openResultPromise]).finally(() => {
				if (generation !== loadGenerationRef.current) return;
				setRefreshing(false);
			});
		},
		[applyLocalState, loadLocalState, loadOpen],
	);

	const refresh = useCallback(() => load(true), [load]);
	const refreshLocalInstallState = useCallback(async () => {
		const generation = ++loadGenerationRef.current;
		setRefreshing(true);
		try {
			const local = await loadLocalState();
			if (generation !== loadGenerationRef.current) return;
			applyLocalState(local);
			setLoading(false);
		} catch (reason) {
			if (generation !== loadGenerationRef.current) return;
			setLocalFailed(true);
			console.warn("Ability local state refresh failed", reason);
			throw reason;
		} finally {
			if (generation === loadGenerationRef.current) setRefreshing(false);
		}
	}, [applyLocalState, loadLocalState]);
	// 内置 skill 的展示文案由主进程按当前语言给出（`skills:builtin.*`），切语言要重新取数。
	const { i18n: i18nInstance } = useTranslation();
	const language = i18nInstance.language;
	useEffect(() => {
		void language;
		load(false);
	}, [load, language]);
	// 技能在别处写入（Agent 经 Vetta 动作、蜂巢技能表单）后跟着刷新本地态。
	useEffect(
		() =>
			window.vetta.skills.onChanged(() => {
				void refreshLocalInstallState().catch(() => undefined);
			}),
		[refreshLocalInstallState],
	);

	// 插件也会在本页之外装上：双击或拖入插件包、Agent 与 CLI 安装。热更新的连接状态不影响列表。
	useEffect(
		() =>
			window.vetta.plugins.onPluginsChanged((event) => {
				if (event?.reason === "dev-status") return;
				void refreshLocalInstallState().catch(() => undefined);
			}),
		[refreshLocalInstallState],
	);

	const market = useMemo(() => mergeAbilityCatalogs([], open.catalog.snapshots), [open.catalog.snapshots]);

	const error = shouldReportAbilityLoadFailure({
		localFailed,
		server: { attempted: false, usable: false },
		open: getOpenMarketplaceLoadState(open.catalog),
	})
		? i18n.t("abilities:error.loadFailed")
		: null;

	return {
		market,
		marketplaceSources: open.catalog.sources,
		marketplaceCatalog: open.catalog,
		ledger,
		mcpSetupStatus,
		skillManifest,
		localSkills,
		swarmSkillColors,
		plugins,
		localPresentations,
		loading,
		refreshing: refreshing || open.refreshing,
		error: [...new Set([error, open.error].filter(Boolean))].join(" / ") || null,
		refresh,
		refreshLocalInstallState,
		addMarketplaceSource: open.addSource,
		updateMarketplaceSource: open.updateSource,
		removeMarketplaceSource: open.removeSource,
		clearMarketplaceSourceCredential: open.clearCredential,
		refreshMarketplaceSource: open.refreshSource,
	};
}
