import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { getVettaHomePath } from "@vetta/action-rpc";
import { isSshProjectUri } from "@vetta/ssh-transport";
import { resolvePluginText } from "@vetta-org/plugin-sdk";
import type { AppMonitorResourceOperation } from "../../preload/api-types/app-monitor.js";
import type { SkillPresentation, SkillProvenance } from "../../preload/api-types/skills.js";
import { resolveProvidedSkillPresentationIcon } from "../../shared/ability-presentation.js";
import { removeAbilityLedgerEntry } from "../abilities/ability-ledger.js";
import type { AbilityLifecycleLogContext } from "../abilities/ability-lifecycle-log.js";
import {
	installedPluginAssetUrl,
	resolveInstalledPluginPresentationIcon,
} from "../abilities/presentation/installed-plugin-presentation.js";
import { loadSkillPackagePresentationIcon } from "../abilities/presentation/skill-package-presentation.js";
import { createDesktopSkillResourceRuntime } from "../agent-runtime/resource-runtime.js";
import { recordAppMonitorEvent } from "../app-monitor/app-monitor-service.js";
import {
	builtinSkillText,
	getBuiltinSkillPaths,
	isBuiltinSkillFile,
	readBuiltinSkillsManifest,
} from "../builtin-skills.js";
import { readDesktopConfig } from "../config/desktop-config-store.js";
import { getAppLanguage } from "../i18n/index.js";
import { getAppLogger } from "../logger.js";
import { listPlugins, pluginAgentContributionService } from "../plugins/plugin-catalog.js";
import { pluginDisplayName } from "../plugins/plugin-display-name.js";
import { shouldListSkill } from "./skill-list-policy.js";
import { buildPluginSkillSources, findPluginSkillSource, resolvePluginSkillPresentation } from "./skill-provenance.js";

const skillsLog = getAppLogger("skills");
const skillsBaseDir = join(getVettaHomePath(), "skills");
const manifestPath = join(getVettaHomePath(), "skills-manifest.json");

function isManagedSkillFile(filePath: string): boolean {
	const path = relative(skillsBaseDir, filePath);
	return path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

export type InstalledSkillType = "skill";

export interface InstalledMarketSkill {
	name: string;
	version: string;
	installedAt: string;
	source: "market";
	enabled: boolean;
	type?: InstalledSkillType;
	alias?: string;
	marketDescription?: string;
}

export interface InstalledCustomSkill {
	name: string;
	version: string;
	installedAt: string;
	source: "custom";
	enabled: boolean;
	type: InstalledSkillType;
	provenance?: SkillProvenance;
	alias?: string;
	description: string;
}

export type InstalledSkill = InstalledMarketSkill | InstalledCustomSkill;

export interface ListedSkill {
	name: string;
	alias?: string;
	description: string;
	source: string;
	/** 结构化来源；缺失时按旧 source 兼容推断。 */
	provenance?: SkillProvenance;
	/** 插件贡献的 skill 来源插件 ID；其它来源未定义。 */
	sourcePluginId?: string;
	/** 来源插件给用户看的名字，按界面语言解析。 */
	sourcePluginName?: string;
	/** 产品界面的展示策略；不影响运行时加载与调用。 */
	presentation?: SkillPresentation;
	type: InstalledSkillType;
	/** 插件贡献 skill 时带宿主插件 iconUrl，供命令区 / 能力页展示。 */
	icon?: string;
	/** 蜂巢技能标记（frontmatter `metadata["vetta-swarm"]`）：工蜂色板序号。 */
	swarm?: { color: number };
}

export function getSkillBaseDir(): string {
	return skillsBaseDir;
}

export function recordSkillResourceEvent(input: {
	name: string;
	type: InstalledSkillType;
	source?: "market" | "custom";
	operation: AppMonitorResourceOperation;
	logContext?: AbilityLifecycleLogContext;
}): void {
	try {
		recordAppMonitorEvent(
			{
				type: "resource.lifecycle",
				resourceKind: input.type,
				operation: input.operation,
				resourceId: input.name,
				...(input.source ? { source: input.source } : {}),
			},
			input.logContext,
		);
	} catch {
		// Monitoring must not affect skill operations.
	}
}

export function readSkillsManifest(): Record<string, InstalledSkill> {
	if (!existsSync(manifestPath)) return {};
	try {
		const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as Record<string, InstalledSkill>;
		for (const [name, entry] of Object.entries(manifest)) {
			// 场景功能已移除：旧清单里遗留的 scene 条目不再对应任何可加载资源。
			if ((entry as { type?: string }).type === "scene") {
				delete manifest[name];
				continue;
			}
			if (entry.enabled === undefined) entry.enabled = true;
		}
		return manifest;
	} catch {
		return {};
	}
}

export function writeSkillsManifest(manifest: Record<string, InstalledSkill>): void {
	const dir = dirname(manifestPath);
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
	writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");
}

/**
 * 把已经写在用户技能目录、却没登记的技能登记为自建技能，能力页才列得出、能启停与删除（迁移写出的技能用）。
 * 已登记的不动；返回是否新登记。
 */
export function registerCustomSkill(skill: { name: string; description: string; alias?: string }): boolean {
	const manifest = readSkillsManifest();
	if (manifest[skill.name]) return false;
	manifest[skill.name] = {
		name: skill.name,
		version: "1.0.0",
		installedAt: new Date().toISOString(),
		source: "custom",
		enabled: true,
		type: "skill",
		description: skill.description,
		...(skill.alias ? { alias: skill.alias } : {}),
	};
	writeSkillsManifest(manifest);
	return true;
}

export function ensureDirWritable(dir: string): void {
	if (!existsSync(dir)) return;
	try {
		const mode = statSync(dir).mode & 0o777;
		if ((mode & 0o200) === 0) chmodSync(dir, mode | 0o200);
	} catch {
		// Let the following write operation report the concrete error.
	}
}

export class SkillService {
	async list(cwd?: string): Promise<ListedSkill[]> {
		const desktopConfig = await readDesktopConfig();
		const includeAgentSkills = desktopConfig.experimental?.agentSkills !== false;
		const pluginRuntime = pluginAgentContributionService.buildRuntimeConfig();
		const skillPathContributions = pluginRuntime?.skillPathContributions ?? [];
		const pluginSkillPaths = skillPathContributions.flatMap((contribution) => contribution.paths);
		const builtinSkillPaths = getBuiltinSkillPaths();
		const loader = createDesktopSkillResourceRuntime({
			includeAgentSkills,
			cwd,
			additionalSkillPaths: [...pluginSkillPaths, ...builtinSkillPaths],
		});
		await loader.reload();
		const { skills } = loader.getSkills();
		const manifest = readSkillsManifest();
		const builtinManifest = readBuiltinSkillsManifest();
		// Provider 呈现由本地包解析：ability.json 优先，plugin.json 作为品牌回退。
		const plugins = listPlugins();
		const pluginById = new Map(plugins.map((plugin) => [plugin.id, plugin]));
		const pluginIconById = new Map(
			plugins.map((plugin) => {
				try {
					return [plugin.id, resolveInstalledPluginPresentationIcon(plugin)] as const;
				} catch (error) {
					skillsLog.warn(`plugin ${plugin.id} presentation ignored`, error);
					return [plugin.id, plugin.iconUrl] as const;
				}
			}),
		);
		const pluginSources = buildPluginSkillSources(skillPathContributions, pluginIconById);
		const language = getAppLanguage();
		const isRemoteProject = cwd !== undefined && isSshProjectUri(cwd);
		const listed = skills
			.map((skill) => {
				const isRemoteSkill = isRemoteProject && (skill.source === "project" || skill.source === "agents-project");
				const isBuiltin = !isRemoteSkill && isBuiltinSkillFile(skill.filePath);
				const builtinEntry = isBuiltin ? builtinManifest[skill.name] : undefined;
				const entry =
					!isRemoteSkill && !isBuiltin && isManagedSkillFile(skill.filePath) ? manifest[skill.name] : undefined;
				return { skill, isRemoteSkill, isBuiltin, builtinEntry, entry };
			})
			.filter(({ skill, isBuiltin, builtinEntry, entry }) =>
				isBuiltin ? builtinEntry?.enabled : shouldListSkill(skill, entry),
			)
			.map(({ skill, isRemoteSkill, isBuiltin, builtinEntry, entry }): ListedSkill => {
				const pluginSource =
					isRemoteSkill || isBuiltin ? undefined : findPluginSkillSource(skill.filePath, pluginSources);
				const sourcePlugin = pluginSource ? pluginById.get(pluginSource.pluginId) : undefined;
				const presentation =
					pluginSource && sourcePlugin
						? resolvePluginSkillPresentation(pluginSource, skill.name, (raw) => {
								const resolved = resolvePluginText(
									raw,
									sourcePlugin.locales,
									language,
									sourcePlugin.defaultLocale,
								);
								const placeholder = raw.match(/^%([^%]+)%$/);
								return placeholder && resolved === placeholder[1] ? undefined : resolved;
							})
						: undefined;
				let declaredIcon: string | undefined;
				if (!isRemoteSkill) {
					try {
						declaredIcon = loadSkillPackagePresentationIcon({
							filePath: skill.filePath,
							baseDir: skill.baseDir,
							...(sourcePlugin
								? { assetUrlResolver: (absolutePath) => installedPluginAssetUrl(sourcePlugin, absolutePath) }
								: {}),
						});
					} catch (error) {
						skillsLog.warn(`skill ${skill.name} presentation ignored`, error);
					}
				}
				const icon = resolveProvidedSkillPresentationIcon({
					skillIcon: declaredIcon,
					providerIcon: pluginSource?.icon,
				});
				return {
					name: skill.name,
					// 内置 Skill 的展示文案跟随宿主语言（catalog 缺译才回落清单里的中文）。
					alias: isBuiltin
						? builtinSkillText(skill.name, "name", builtinEntry?.alias || skill.alias)
						: skill.alias || entry?.alias,
					description: isBuiltin
						? (builtinSkillText(skill.name, "description", builtinEntry?.description) ?? skill.description)
						: (entry?.source === "market" ? entry.marketDescription : entry?.description) || skill.description,
					source: isBuiltin ? "builtin" : pluginSource ? "plugin" : skill.source,
					provenance: isBuiltin
						? { kind: "builtin", providerId: "vetta" }
						: pluginSource
							? { kind: "provided", providerType: "plugin", providerId: pluginSource.pluginId }
							: (skill.provenance ?? { kind: "native", scope: skill.source }),
					...(presentation ? { presentation } : {}),
					...(pluginSource ? { sourcePluginId: pluginSource.pluginId } : {}),
					...(sourcePlugin ? { sourcePluginName: pluginDisplayName(sourcePlugin, getAppLanguage()) } : {}),
					type: "skill",
					...(icon ? { icon } : {}),
					...(skill.swarm ? { swarm: { color: skill.swarm.color } } : {}),
				};
			});

		const bySource: Record<string, number> = {};
		for (const item of listed) bySource[item.source] = (bySource[item.source] ?? 0) + 1;
		skillsLog.debug("skills listed", {
			scope: cwd ? "workspace" : "global",
			includeAgentSkills,
			total: listed.length,
			bySource,
		});
		return listed;
	}

	getManifest(): Record<string, InstalledSkill> {
		return readSkillsManifest();
	}

	setEnabled(name: string, enabled: boolean): { name: string; enabled: boolean } {
		const manifest = readSkillsManifest();
		const entry = manifest[name];
		if (!entry) throw new Error(`Skill "${name}" is not installed`);
		if (entry.enabled !== enabled) {
			entry.enabled = enabled;
			writeSkillsManifest(manifest);
			recordSkillResourceEvent({
				name,
				type: "skill",
				source: entry.source,
				operation: enabled ? "enabled" : "disabled",
			});
		}
		return { name, enabled: entry.enabled };
	}

	toggle(name: string): { name: string; enabled: boolean } {
		const entry = readSkillsManifest()[name];
		if (!entry) throw new Error(`Skill "${name}" is not installed`);
		return this.setEnabled(name, !entry.enabled);
	}

	async uninstall(name: string): Promise<void> {
		const manifest = readSkillsManifest();
		const baseDir = getSkillBaseDir();
		ensureDirWritable(baseDir);
		const skillDir = join(baseDir, name);
		const previous = manifest[name];
		if (existsSync(skillDir)) {
			ensureDirWritable(skillDir);
			await rm(skillDir, { recursive: true, force: true });
		}
		delete manifest[name];
		writeSkillsManifest(manifest);
		removeAbilityLedgerEntry("skill", name);
		recordSkillResourceEvent({
			name,
			type: "skill",
			source: previous?.source,
			operation: "uninstalled",
		});
	}
}

const desktopSkillService = new SkillService();

export function getDesktopSkillService(): SkillService {
	return desktopSkillService;
}
