import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getVettaHomePath } from "@vetta/action-rpc";
import { atomicWriteJSONAsync } from "@vetta/toolkit/atomic-write";
import {
	AGENT_PROFILES_SCHEMA_VERSION,
	type AgentBlueprint,
	type AgentProfile,
	type AgentProfilesDocument,
	type CreateAgentProfileInput,
	type DeleteAgentProfileInput,
	normalizeMentionHandle,
	parseAgentProfilesDocument,
	type UpdateAgentProfileInput,
} from "../../shared/agent-profiles.js";
import { getAppLogger } from "../logger.js";
import { agentBlueprintRegistry, resolveAgentBlueprint } from "./agent-blueprint-registry.js";
import { type ResolvedAgentProfile, resolveAgentProfile } from "./agent-profile-resolution.js";
import { readLegacyAgentProfiles } from "./legacy-agent-profile-import.js";
import { reconcilePluginAgentPresets } from "./plugin-agent-preset-reconcile.js";
import { dropRetiredHostProfiles } from "./retired-host-profiles.js";

const log = getAppLogger("agent-profiles");

/**
 * 提供方维护的资源被要求改写或删除时的错误。
 *
 * 这些资源由提供方 1:1 维护：插件升级会整体覆盖它们，任何就地改动都活不过下一次同步，所以
 * 写入直接拒掉而不是先接受再被盖掉。用一个稳定的标识而不是人读文案：渲染进程要据此给出可读
 * 提示，而这条路径正常情况下走不到——UI 根本不该给出编辑入口。
 */
export const PROVIDED_RESOURCE_WRITE_ERROR = "AGENT_RESOURCE_PROVIDED_BY_EXTENSION";

export interface AgentProfileStoreOptions {
	/** `profiles.json`. */
	readonly file: string;
	/** The Agent Team configuration tree that existing profiles are imported from while `file` is absent. */
	readonly legacyRoot: string;
	readonly createId?: () => string;
	readonly now?: () => number;
}

/**
 * Agent Profiles: the library of personas a user can bind to an ordinary conversation or a scheduled task. Every
 * reader resolves profiles here.
 *
 * The library lives in one file. Until that file exists, the first read imports the library profiles from the
 * Agent Team configuration and writes the file, so the import runs once per installation and a profile deleted
 * afterwards stays deleted.
 */
export class AgentProfileStore {
	private document: AgentProfilesDocument | undefined;
	private loadPromise: Promise<AgentProfilesDocument> | undefined;
	private mutationTail: Promise<void> = Promise.resolve();
	private readonly changeListeners = new Set<() => void>();
	private readonly createId: () => string;
	private readonly now: () => number;

	constructor(private readonly options: AgentProfileStoreOptions) {
		this.createId = options.createId ?? (() => crypto.randomUUID());
		this.now = options.now ?? Date.now;
	}

	async list(): Promise<readonly AgentProfile[]> {
		return (await this.read()).profiles;
	}

	/** The profile with this id resolved into session input; undefined when it is gone or its provider is. */
	async resolve(agentProfileId: string): Promise<ResolvedAgentProfile | undefined> {
		const profile = (await this.read()).profiles.find((candidate) => candidate.id === agentProfileId);
		return profile ? resolveAgentProfile(profile) : undefined;
	}

	async listBlueprints(): Promise<readonly AgentBlueprint[]> {
		return agentBlueprintRegistry.list();
	}

	/**
	 * 订阅「插件预设被重铺」。变更由插件装卸、热重载或切换语言触发，不是用户的编辑。
	 *
	 * 用户自己的改动不从这里发：那是渲染进程自己发起的写入，它手上已经有结果，再推一次只会把
	 * 正在编辑的表单顶掉。
	 */
	onChanged(listener: () => void): () => void {
		this.changeListeners.add(listener);
		return () => this.changeListeners.delete(listener);
	}

	/**
	 * 按插件清单此刻的样子重铺档案库里属于插件的那一部分。返回是否真的改出了东西。
	 *
	 * 注册表刷新只改了主进程的解析表，用户看到的智能体来自已经读进内存的档案库，不重铺就会一直
	 * 停在旧阵容直到重启 App。
	 */
	async syncPluginPresets(): Promise<boolean> {
		const changed = await this.enqueue(async () => {
			const current = await this.read();
			const reconciled = reconcileWithPluginPresets(current.profiles, this.now);
			if (!reconciled) return false;
			await this.persist("sync-plugin-presets", {
				...current,
				revision: current.revision + 1,
				profiles: reconciled,
			});
			return true;
		});
		if (changed) {
			for (const listener of [...this.changeListeners]) {
				try {
					listener();
				} catch (error) {
					// 一个订阅者出错不该拦住其余订阅者。
					log.warn("agent profile change listener failed", { error: errorMessage(error) });
				}
			}
		}
		return changed;
	}

	async createAgent(input: CreateAgentProfileInput): Promise<AgentProfile> {
		const profile = await this.mutate("create-agent", (profiles) => {
			const blueprint = resolveAgentBlueprint(input.blueprintId);
			if (!blueprint) throw new Error(`Unknown agent blueprint: ${input.blueprintId}`);
			const now = this.now();
			const created: AgentProfile = {
				id: this.createId(),
				revision: 1,
				name: input.name.trim(),
				description: input.description?.trim() ?? "",
				...(input.avatar ? { avatar: input.avatar } : {}),
				mentionHandle: normalizeMentionHandle(input.mentionHandle),
				blueprintId: input.blueprintId,
				abilities: createAgentAbilities(input.abilities, blueprint.defaultAbilities),
				createdAt: now,
				updatedAt: now,
			};
			ensureUniqueHandle(profiles, created.mentionHandle, undefined);
			return { profiles: [...profiles, created], result: created };
		});
		log.info("agent profile created", { agentProfileId: profile.id, blueprintId: profile.blueprintId });
		return profile;
	}

	async updateAgent(agentProfileId: string, input: UpdateAgentProfileInput): Promise<AgentProfile> {
		const updated = await this.mutate("update-agent", (profiles) => {
			const index = profiles.findIndex((profile) => profile.id === agentProfileId);
			if (index < 0) throw new Error(`Agent profile not found: ${agentProfileId}`);
			const current = profiles[index]!;
			// 提供方维护的档案不接受编辑：下一次插件同步会用清单重铺它，改动留不下来。
			if (current.source) throw new Error(PROVIDED_RESOURCE_WRITE_ERROR);
			if (current.revision !== input.expectedRevision)
				throw new Error("Agent profile changed; reload before saving");
			const mentionHandle = normalizeMentionHandle(input.mentionHandle);
			ensureUniqueHandle(profiles, mentionHandle, agentProfileId);
			// 留空即清除覆盖，回到 blueprint 默认；写成空串会让下游的 `?? blueprint` 兜底失效。
			const systemPrompt = input.systemPrompt === undefined ? current.systemPrompt : input.systemPrompt.trim();
			const { avatar: _avatar, systemPrompt: _systemPrompt, ...unchanged } = current;
			const next: AgentProfile = {
				...unchanged,
				name: input.name.trim(),
				description: input.description.trim(),
				...(systemPrompt ? { systemPrompt } : {}),
				...(input.avatar ? { avatar: input.avatar } : {}),
				mentionHandle,
				abilities: {
					selectionMode: input.abilities.selectionMode ?? "custom",
					skills: [...input.abilities.skills],
					mcpServers: [...input.abilities.mcpServers],
					plugins: [...input.abilities.plugins],
					...(input.abilities.extensions ? { extensions: cloneExtensions(input.abilities.extensions) } : {}),
				},
				revision: current.revision + 1,
				updatedAt: this.now(),
			};
			const nextProfiles = [...profiles];
			nextProfiles[index] = next;
			return { profiles: nextProfiles, result: next };
		});
		log.info("agent profile updated", { agentProfileId, revision: updated.revision });
		return updated;
	}

	async deleteAgent(agentProfileId: string, input: DeleteAgentProfileInput): Promise<void> {
		const deleted = await this.mutate("delete-agent", (profiles) => {
			const profile = profiles.find((candidate) => candidate.id === agentProfileId);
			if (!profile) throw new Error(`Agent profile not found: ${agentProfileId}`);
			// 提供方维护的档案不接受删除：它在下一次同步会被原样补回来，删除只会制造「删了又回来」
			// 的错觉。UI 也不给入口，这里是最后一道闸。
			if (profile.source) throw new Error(PROVIDED_RESOURCE_WRITE_ERROR);
			if (profile.revision !== input.expectedRevision) {
				throw new Error("Agent profile changed; reload before deleting");
			}
			return { profiles: profiles.filter((candidate) => candidate.id !== agentProfileId), result: profile };
		});
		log.info("agent profile deleted", { agentProfileId: deleted.id, revision: deleted.revision });
	}

	private read(): Promise<AgentProfilesDocument> {
		if (this.document) return Promise.resolve(this.document);
		this.loadPromise ??= this.load()
			.then((document) => {
				this.document = document;
				return document;
			})
			.catch((error: unknown) => {
				log.error("failed to read agent profiles", { error: errorMessage(error) });
				throw new Error("Agent profiles could not be loaded", { cause: error });
			})
			.finally(() => {
				this.loadPromise = undefined;
			});
		return this.loadPromise;
	}

	/**
	 * Reads `profiles.json`, importing the Agent Team library first when the file does not exist yet, and lays down
	 * the plugin presets. Writes back whenever either step changed something, the import always.
	 */
	private async load(): Promise<AgentProfilesDocument> {
		const stored = await readOptionalText(this.options.file);
		if (stored !== undefined) {
			const document = parseAgentProfilesDocument(JSON.parse(stored));
			const reconciled = this.reconcileOnLoad(document.profiles);
			if (!reconciled) return document;
			return this.write("install-plugin-presets", {
				...document,
				revision: document.revision + 1,
				profiles: reconciled,
			});
		}
		const legacy = await readLegacyAgentProfiles(this.options.legacyRoot, log);
		const reconciled = this.reconcileOnLoad(legacy.profiles) ?? legacy.profiles;
		// 宿主当年铺下的装机档案要等预设认领过才清：认领时会盖上提供方的戳，据此才放得过它们。
		const profiles = legacy.hostPresetsRetired ? reconciled : dropRetiredHostProfiles(reconciled);
		const document = await this.write("import-legacy-profiles", {
			schemaVersion: AGENT_PROFILES_SCHEMA_VERSION,
			revision: 1,
			profiles,
		});
		log.info("agent profiles imported", { imported: legacy.profiles.length, profiles: profiles.length });
		return document;
	}

	/**
	 * 宿主不带装机档案：用户第一次打开时看到的插件智能体全部来自这一步。对齐失败只说明这一轮重铺
	 * 不成立，退回已存的那一份，下次再对齐；为它让整个档案库读废，用户失去的就是全部智能体。
	 */
	private reconcileOnLoad(profiles: readonly AgentProfile[]): readonly AgentProfile[] | undefined {
		try {
			return reconcileWithPluginPresets(profiles, this.now);
		} catch (error) {
			log.error("agent preset reconcile failed; using stored profiles", { error: errorMessage(error) });
			return undefined;
		}
	}

	private mutate<TResult>(
		operationName: string,
		apply: (profiles: readonly AgentProfile[]) => {
			readonly profiles: readonly AgentProfile[];
			readonly result: TResult;
		},
	): Promise<TResult> {
		return this.enqueue(async () => {
			const current = await this.read();
			const mutation = apply(current.profiles);
			await this.persist(operationName, {
				...current,
				revision: current.revision + 1,
				profiles: mutation.profiles,
			});
			return mutation.result;
		});
	}

	/** 串行化所有写入：并发的两笔改动各自基于同一份旧文档，后写的那笔会吃掉前一笔。 */
	private enqueue<TResult>(operation: () => Promise<TResult>): Promise<TResult> {
		const queued = this.mutationTail.catch(() => undefined).then(operation);
		this.mutationTail = queued.then(
			() => undefined,
			() => undefined,
		);
		return queued;
	}

	/** Validates, writes and only then publishes the document, so a failed write leaves memory as it was. */
	private async persist(operationName: string, document: AgentProfilesDocument): Promise<void> {
		this.document = await this.write(operationName, document);
	}

	private async write(operationName: string, document: AgentProfilesDocument): Promise<AgentProfilesDocument> {
		const parsed = parseAgentProfilesDocument(document);
		try {
			await atomicWriteJSONAsync(this.options.file, parsed);
		} catch (error) {
			log.error("failed to persist agent profiles", {
				operation: operationName,
				revision: parsed.revision,
				error: errorMessage(error),
			});
			throw error;
		}
		return parsed;
	}
}

const vettaHome = getVettaHomePath();

export const agentProfileStore = new AgentProfileStore({
	file: join(vettaHome, "agent-profiles", "profiles.json"),
	legacyRoot: join(vettaHome, "agent-teams"),
});

function reconcileWithPluginPresets(
	profiles: readonly AgentProfile[],
	now: () => number,
): readonly AgentProfile[] | undefined {
	return reconcilePluginAgentPresets({
		profiles,
		presets: agentBlueprintRegistry.listPluginAgents(),
		declaredBlueprintIds: agentBlueprintRegistry.listDeclaredBlueprintIds(),
		now,
	})?.profiles;
}

function ensureUniqueHandle(profiles: readonly AgentProfile[], handle: string, exceptId: string | undefined): void {
	if (!handle) throw new Error("Mention handle must not be empty");
	if (profiles.some((profile) => profile.id !== exceptId && normalizeMentionHandle(profile.mentionHandle) === handle))
		throw new Error(`Mention handle already exists: ${handle}`);
}

function cloneExtensions(extensions: Readonly<Record<string, readonly string[]>>): Record<string, string[]> {
	return Object.fromEntries(Object.entries(extensions).map(([id, values]) => [id, [...values]]));
}

function createAgentAbilities(
	input: CreateAgentProfileInput["abilities"],
	defaults: AgentProfile["abilities"],
): AgentProfile["abilities"] {
	const source = input ?? defaults;
	return {
		selectionMode: input?.selectionMode ?? (input ? "custom" : (defaults.selectionMode ?? "custom")),
		skills: [...(source.skills ?? defaults.skills)],
		mcpServers: [...(source.mcpServers ?? defaults.mcpServers)],
		plugins: [...(source.plugins ?? defaults.plugins)],
		...(source.extensions ? { extensions: cloneExtensions(source.extensions) } : {}),
	};
}

async function readOptionalText(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return undefined;
		throw error;
	}
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
