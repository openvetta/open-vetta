import { SettingsAiAssistButtonView } from "@vetta-org/theme-ui/settings";
import { SegmentedControl } from "@vetta-org/theme-ui/shared";
import { Button, cn, INPUT_FILL_CLASS, Input } from "@vetta-org/ui";
import { useNavigate } from "@tanstack/react-router";
import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { defaultConversationCwdAtom } from "@shared/store/project-atoms";
import { CapabilitiesTour } from "@shared/tour";
import { prefillGitHubBuildChat } from "../lib/github-build-request";
import { preparePluginChat, prepareSkillChat } from "../lib/plugin-creation-request";
import { useAtomValue } from "jotai";
import { resolveCategoryLabel } from "../lib/ability-presentation";
import {
	ABILITY_CATEGORY_CONNECTORS,
	ABILITY_CATEGORY_OTHER,
	ABILITY_CATEGORY_VETTA_BUILTIN,
	ABILITY_GROUP_COMMUNITY,
	ABILITY_GROUP_PERSONAL_SKILLS,
	ABILITY_GROUP_PERSONAL_TOOLS,
	ABILITY_GROUP_SWARM_SKILLS,
	ABILITY_GROUP_UNIVERSAL_SKILLS,
	EMPTY_ABILITY_FILTER,
	type AbilitiesModel,
	type AbilityGroup,
	type AbilityItem,
	type AbilityScope,
} from "../types";
import { AbilitiesBanner } from "./AbilitiesBanner";
import { AbilityCard } from "./AbilityCard";
import { AbilityFilterMenu, countActiveAbilityFilters } from "./AbilityFilterMenu";
import { AbilityMcpDialogs } from "./AbilityMcpDialogs";
import { AbilityUpdatesStage } from "./AbilityUpdatesStage";
import { AddAbilityMenu } from "./AddAbilityMenu";
import { CreatePluginStage } from "./CreatePluginStage";
import { GitHubInstallStage } from "./GitHubInstallStage";
import { MarketplaceSourcesDialog } from "./MarketplaceSourcesDialog";
import { SwarmSkillCard } from "./swarm/SwarmSkillCard";
import { SwarmSkillStage, type SwarmSkillStageTarget } from "./swarm/SwarmSkillStage";

const easeOut = [0.22, 1, 0.36, 1] as const;

/** 能力页不带项目目录列举技能，通用技能只会来自这一处。 */
const UNIVERSAL_SKILLS_DIRECTORY = "~/.agents/skills";

/** 蜂巢技能组折叠时露出的行数。 */
const SWARM_GROUP_ROWS = 2;
/** 卡片网格的两列断点，与下面网格的 `min-[800px]:grid-cols-2` 一致。 */
const ABILITY_GRID_TWO_COLUMNS = "(min-width: 800px)";

function useAbilityGridColumns(): number {
	const [twoColumns, setTwoColumns] = useState(() => window.matchMedia?.(ABILITY_GRID_TWO_COLUMNS).matches ?? false);
	useEffect(() => {
		const query = window.matchMedia?.(ABILITY_GRID_TWO_COLUMNS);
		if (!query) return;
		const update = (): void => setTwoColumns(query.matches);
		update();
		query.addEventListener("change", update);
		return () => query.removeEventListener("change", update);
	}, []);
	return twoColumns ? 2 : 1;
}

function isUserSwarmSkill(item: AbilityItem): boolean {
	return item.type === "skill" && item.swarm !== undefined && !item.isBuiltin;
}

export function AbilitiesPageView({ model }: { model: AbilitiesModel }): JSX.Element {
	const { t, i18n } = useTranslation("abilities");
	// 卡片 memo 只看 item；model 每次渲染都是新对象，这里给卡片一个稳定代理，调用时转给最新 model。
	const modelRef = useRef(model);
	modelRef.current = model;
	const cardModel = useMemo(
		() => new Proxy({} as AbilitiesModel, { get: (_target, key) => modelRef.current[key as keyof AbilitiesModel] }),
		[],
	);
	const scrollRef = useRef<HTMLDivElement>(null);
	// 标签在顶栏里，滚到哪都能点：换了分类从头看起，不停在新列表的半中间。
	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在切换分类时回到顶部
	useLayoutEffect(() => {
		if (scrollRef.current) scrollRef.current.scrollTop = 0;
	}, [model.category]);
	const skillFileInputRef = useRef<HTMLInputElement>(null);
	const pluginFileInputRef = useRef<HTMLInputElement>(null);
	const [sourcesDialogOpen, setSourcesDialogOpen] = useState(false);
	const [gitHubStageOpen, setGitHubStageOpen] = useState(false);
	const [createPluginStageOpen, setCreatePluginStageOpen] = useState(false);
	const conversationCwd = useAtomValue(defaultConversationCwdAtom);
	const [swarmStage, setSwarmStage] = useState<SwarmSkillStageTarget | null>(null);
	const [swarmExpanded, setSwarmExpanded] = useState(false);
	// 蜂巢技能组只露两行，其余折叠；列数跟着卡片网格的断点走。
	const swarmVisibleCount = SWARM_GROUP_ROWS * useAbilityGridColumns();
	const navigate = useNavigate();
	const openConversation = (): void =>
		void navigate({ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(conversationCwd) } });
	const createSwarmSkill = (): void =>
		setSwarmStage({
			kind: "create",
			// 新技能默认换一只颜色，和已有的工蜂区分开。
			draft: { name: "", description: "", color: model.allItems.filter(isUserSwarmSkill).length % 16, body: "" },
		});
	const isPublic = model.scope === "discover" || (model.scope as string) === "public";
	const filtered = countActiveAbilityFilters(model.filter) > 0;
	// 「公开」只剩一组时（搜索命中很少）标题不提供任何区分，直接列卡片；「个人」的标题说明来路，始终显示。
	// 蜂巢技能组即使是唯一一组也要标题：它是一个独立栏目，不是搜索命中的一堆卡片。
	const showGroupHeadings =
		!isPublic || model.groups.length > 1 || model.groups[0]?.category === ABILITY_GROUP_SWARM_SKILLS;
	const groupLabel = (group: AbilityGroup): string => {
		// 客户端合成的分组没有译名块，展示名走 i18n；其余分类用目录自带的译名。
		switch (group.category) {
			case ABILITY_CATEGORY_CONNECTORS:
				return t("group.connectors");
			case ABILITY_CATEGORY_OTHER:
				return t("group.other");
			case ABILITY_CATEGORY_VETTA_BUILTIN:
				return t("group.vettaBuiltin");
			case ABILITY_GROUP_PERSONAL_SKILLS:
				return t("group.personalSkills");
			case ABILITY_GROUP_PERSONAL_TOOLS:
				return t("group.personalTools");
			case ABILITY_GROUP_UNIVERSAL_SKILLS:
				return t("group.universalSkills");
			case ABILITY_GROUP_COMMUNITY:
				return t("group.community");
			case ABILITY_GROUP_SWARM_SKILLS:
				return t("group.swarmSkills");
			default:
				return resolveCategoryLabel(group.category, group.categoryI18n, i18n.language);
		}
	};

	return (
		<div className="relative flex h-full w-full flex-1 flex-col overflow-hidden">
			<input
				ref={skillFileInputRef}
				type="file"
				accept=".zip,.tar.gz,.tgz,application/zip,application/gzip,application/x-gzip"
				className="hidden"
				onChange={(event) => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (file) model.importSkillArchive(file);
				}}
			/>
			<input
				ref={pluginFileInputRef}
				type="file"
				accept=".vettapkg,application/vnd.vetta.plugin+zip,.zip,application/zip"
				className="hidden"
				onChange={(event) => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (file) model.importPluginArchive(file);
				}}
			/>

			<div ref={scrollRef} className="flex-1 overflow-y-auto pb-8 [scrollbar-gutter:stable]">
				<div className="sticky top-0 z-20 isolate px-8 pb-4">
					<div
						aria-hidden
						className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-background via-background/95 to-transparent"
					/>
					<motion.div
						className="mx-auto flex w-full max-w-4xl items-end justify-between gap-4"
						initial={{ opacity: 0, y: -8 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{ duration: 0.5, ease: easeOut }}
					>
						<div className="min-w-0">
							<h1 className="bg-gradient-to-br from-foreground via-foreground to-foreground/70 bg-clip-text text-[26px] font-bold leading-tight tracking-tight text-transparent">
								{t("page.title")}
							</h1>
						</div>
						<div className="flex min-h-8 shrink-0 items-center gap-2">
							{model.batchUpdate.availableCount > 0 || model.batchUpdate.phase === "running" ? (
								<Button variant="secondary" size="sm" onClick={model.batchUpdate.show}>
									{model.batchUpdate.phase === "running" ? (
										<>
											<span aria-hidden className="vetta-live-spin h-3.5 w-3.5" />
											{t("updateAll.progress", {
												done: model.batchUpdate.finishedCount,
												total: model.batchUpdate.rows.length,
											})}
										</>
									) : (
										<>
											{t("updateAll.trigger")}
											<span className="tabular-nums text-amber-600 dark:text-amber-400">
												{model.batchUpdate.availableCount}
											</span>
										</>
									)}
								</Button>
							) : null}
							<SettingsAiAssistButtonView
								label={t("createPlugin.title")}
								onClick={() => setCreatePluginStageOpen(true)}
							/>
							<Button variant="ghost" size="sm" onClick={() => setSourcesDialogOpen(true)}>
								<span className="icon-[mdi--github] h-3.5 w-3.5" />
								{t("sources.trigger")}
							</Button>
							<Button
								variant="ghost"
								size="icon-sm"
								disabled={model.refreshing}
								onClick={model.refresh}
								aria-label={t("actions.refresh")}
								title={t("actions.refresh")}
							>
								<span
									className={`icon-[solar--refresh-linear] h-3.5 w-3.5 ${model.refreshing ? "animate-spin" : ""}`}
								/>
							</Button>
							<div data-tour="capabilities-scope">
								<SegmentedControl
									items={[
										{ key: "discover" as AbilityScope, label: t("scope.discover") },
										{ key: "mine" as AbilityScope, label: t("scope.mine") },
									]}
									value={model.scope}
									onChange={model.setScope}
								/>
							</div>
						</div>
					</motion.div>
				</div>
				<div className="px-8 pt-5">
					<div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
						{isPublic && <AbilitiesBanner icons={model.bannerIcons} />}

						<div data-tour="capabilities-search-add" className="flex flex-wrap items-center justify-between gap-3">
							<div className="flex min-w-0 flex-wrap items-center gap-2">
								<div className="relative w-56 shrink-0">
									<span className="icon-[solar--magnifer-linear] absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/40" />
									<Input
										type="text"
										placeholder={t("search.placeholder")}
										value={model.searchQuery}
										onChange={(event) => model.setSearchQuery(event.target.value)}
										className={cn(INPUT_FILL_CLASS, "pl-8 pr-3")}
									/>
								</div>
							</div>
							<div className="flex items-center gap-2">
								<AbilityFilterMenu
									filter={model.filter}
									counts={model.typeCounts}
									showProvenance={isPublic}
									onChange={model.setFilter}
								/>
								<AddAbilityMenu
									importing={model.importing}
									onInstallFromGitHub={() => setGitHubStageOpen(true)}
									onImportSkill={() => {
										model.setScope("mine");
										skillFileInputRef.current?.click();
									}}
									onImportPlugin={() => {
										model.setScope("mine");
										pluginFileInputRef.current?.click();
									}}
									onAddMcp={() => {
										model.setScope("mine");
										model.startAddManualMcp();
									}}
									onCreateSwarmSkill={() => {
										// 蜂巢技能只列在「公开」的蜂巢技能栏里。
										model.setScope("discover");
										model.setCategory(null);
										createSwarmSkill();
									}}
								/>
							</div>
						</div>

						{model.errors.length > 0 && (
							<div className="flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 text-[12px] text-muted-foreground/70">
								<span className="icon-[solar--info-circle-linear] mt-0.5 h-3.5 w-3.5 shrink-0" />
								<span>{t("error.partial", { error: model.errors.join(" / ") })}</span>
							</div>
						)}
						<div data-tour="capabilities-list">
							{model.loading ? (
								<div className="flex min-h-52 flex-col items-center justify-center gap-2 text-muted-foreground/60">
									<span className="icon-[solar--refresh-linear] h-8 w-8 animate-spin" />
									<span className="text-[12px]">{t("loading")}</span>
								</div>
							) : model.items.length === 0 ? (
								<div className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-xl border border-border/50 bg-card/30 text-center">
									<span className="icon-[solar--magic-stick-3-linear] h-10 w-10 text-muted-foreground/50" />
									<div>
										<p className="text-[13px] font-semibold text-foreground">
											{model.searchQuery || filtered
												? t("empty.noMatch")
												: isPublic
													? t("empty.discover")
													: t("empty.mine")}
										</p>
										<p className="mt-1 text-[11px] text-muted-foreground/60">
											{filtered
												? t("empty.filteredHint")
												: model.searchQuery
													? t("empty.noMatchHint")
													: t("empty.hint")}
										</p>
									</div>
									{filtered && (
										<Button variant="secondary" size="sm" onClick={() => model.setFilter(EMPTY_ABILITY_FILTER)}>
											{t("filter.reset")}
										</Button>
									)}
								</div>
							) : (
								<div className="flex flex-col gap-8">
									{model.groups.map((group) => (
										<section key={group.category} className="flex flex-col gap-2">
											{showGroupHeadings && (
												<div className="flex items-baseline gap-2 px-3">
													<h2 className="text-[13px] font-semibold text-foreground/90">{groupLabel(group)}</h2>
													<span className="text-[11px] tabular-nums text-muted-foreground/50">
														{group.items.length + (group.hiddenCount ?? 0)}
													</span>
													{group.category === ABILITY_GROUP_UNIVERSAL_SKILLS && (
														<span className="truncate font-mono text-[11px] text-muted-foreground/50">
															{UNIVERSAL_SKILLS_DIRECTORY}
														</span>
													)}
												</div>
											)}
											<div className="grid grid-cols-1 gap-x-3 gap-y-0.5 min-[800px]:grid-cols-2">
												{(group.category === ABILITY_GROUP_SWARM_SKILLS && !swarmExpanded
													? group.items.slice(0, swarmVisibleCount)
													: group.items
												).map((item) =>
													group.category === ABILITY_GROUP_SWARM_SKILLS && item.type === "skill" ? (
														<SwarmSkillCard
															key={item.id}
															item={item}
															onOpen={() =>
																item.providerName
																	? void navigate({ to: "/abilities", search: { detail: item.id } })
																	: setSwarmStage({ kind: "open", name: item.slug, builtin: item.isBuiltin })
															}
														/>
													) : (
														<AbilityCard key={item.id} item={item} model={cardModel} />
													),
												)}
											</div>
											{group.category === ABILITY_GROUP_SWARM_SKILLS && group.items.length > swarmVisibleCount ? (
												<div className="flex px-3">
													<Button
														variant="ghost"
														size="xs"
														aria-expanded={swarmExpanded}
														onClick={() => setSwarmExpanded((expanded) => !expanded)}
													>
														{swarmExpanded
															? t("swarm.collapse")
															: t("swarm.expand", { count: group.items.length - swarmVisibleCount })}
														<span
															className={cn(
																"icon-[solar--alt-arrow-down-linear] h-3 w-3 transition-transform",
																swarmExpanded && "rotate-180",
															)}
														/>
													</Button>
												</div>
											) : null}
											{group.hiddenCount ? (
												<div className="flex justify-center pt-2">
													<Button variant="secondary" size="sm" onClick={model.loadMore}>
														{t("actions.loadMore", { remaining: group.hiddenCount })}
													</Button>
												</div>
											) : null}
										</section>
									))}
								</div>
							)}
						</div>
					</div>
				</div>
			</div>

			{model.batchUpdate.open ? <AbilityUpdatesStage model={model.batchUpdate} /> : null}
			<AbilityMcpDialogs mcp={model.mcp} />
			{createPluginStageOpen ? (
				<CreatePluginStage
					onClose={() => setCreatePluginStageOpen(false)}
					onStart={(request) => {
						const start = (projects: Parameters<typeof preparePluginChat>[2]): void => {
							setCreatePluginStageOpen(false);
							preparePluginChat(conversationCwd, request, projects);
							openConversation();
						};
						window.vetta.config.get().then(
							(config) => start([...config.projects, ...config.archivedProjects]),
							// 读不到项目列表只影响避开重名，不拦着用户开始。
							() => start([]),
						);
					}}
					onCreateSkill={(idea) => {
						setCreatePluginStageOpen(false);
						prepareSkillChat(conversationCwd, idea);
						openConversation();
					}}
				/>
			) : null}
			{gitHubStageOpen ? (
				<GitHubInstallStage
					onClose={() => setGitHubStageOpen(false)}
					onInstalled={() => void model.refreshLocalInstallState().catch(() => undefined)}
					onDone={() => {
						setGitHubStageOpen(false);
						// 装好的能力列在「我的」里。
						model.setScope("mine");
					}}
					onAddSource={model.addMarketplaceSource}
					onBuild={(request) => {
						setGitHubStageOpen(false);
						prefillGitHubBuildChat(conversationCwd, request);
						openConversation();
					}}
				/>
			) : null}
			{sourcesDialogOpen && (
				<MarketplaceSourcesDialog
					sources={model.marketplaceSources}
					catalog={model.marketplaceCatalog}
					refreshing={model.refreshing}
					onRefresh={model.refreshMarketplaceSource}
					onAdd={async (input) => {
						await model.addMarketplaceSource(input);
						model.setScope("discover");
					}}
					onUpdate={model.updateMarketplaceSource}
					onRemove={model.removeMarketplaceSource}
					onClearCredential={model.clearMarketplaceSourceCredential}
					onClose={() => setSourcesDialogOpen(false)}
				/>
			)}
			{swarmStage ? (
				<SwarmSkillStage
					key={swarmStage.kind === "open" ? `open:${swarmStage.name}` : `create:${swarmStage.draft.name}`}
					target={swarmStage}
					onCopy={(draft) => setSwarmStage({ kind: "create", draft })}
					onDelete={(name) => {
						const item = model.allItems.find((candidate) => isUserSwarmSkill(candidate) && candidate.slug === name);
						if (item) model.uninstall(item);
					}}
					onClose={() => setSwarmStage(null)}
				/>
			) : null}
			<CapabilitiesTour />
		</div>
	);
}
