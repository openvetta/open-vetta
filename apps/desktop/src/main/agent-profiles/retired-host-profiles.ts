import type { AgentProfile } from "../../shared/agent-profiles.js";

/**
 * 宿主当年随包铺下的装机档案 id。
 *
 * 人设已经全部移交扩展，这批档案里只有被扩展认领的那几份还活着（认领时会盖上提供方的戳），
 * 其余的 blueprint 永远解析不到，留着就是一列点不动的死档案。id 写死在这里是因为它们是宿主
 * 自己的历史，不是任何扩展的知识。
 */
export const RETIRED_HOST_AGENT_PROFILE_IDS: ReadonlySet<string> = new Set([
	"be72a2d2-5463-4d20-9ac2-3fd78e9fbb2e", // Master
	"2fef0dcb-7798-4060-8694-f34b74696d0a", // Researcher
	"934d1f05-1093-4d56-94a1-00642d7eaab6", // Architect
	"d9e51357-04b8-481d-af80-a08e1a362322", // Executor
	"2680428f-7e1e-46e4-9d54-7a841ac3cbd5", // Auditor
	"c0a9ab1e-059f-40dd-91d7-92a6f1e8d52c", // Optimizer
	"6d8baef0-b15d-43a1-8f25-826eae651779", // Synthesizer
	"f162c69d-fc73-443d-af31-b53a1563f43c", // Translator
]);

/**
 * 清掉宿主留下的装机档案。必须在插件预设对齐之后跑：被扩展接管的角色那时已经盖上提供方的戳，
 * 这里据此放过它们，用户改过的名字、@handle 与能力也就一并留住。用户自建的档案永远不动。
 */
export function dropRetiredHostProfiles(profiles: readonly AgentProfile[]): readonly AgentProfile[] {
	return profiles.filter((profile) => !(RETIRED_HOST_AGENT_PROFILE_IDS.has(profile.id) && !profile.source));
}
