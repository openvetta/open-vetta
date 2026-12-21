/**
 * The persona prompts the built-in `preset-agent` plugin gave its agents before agent profiles were retired
 * (ADR-0186). A profile the user created from one of them without writing its own prompt ran on this text, and
 * the plugin no longer ships it, so the migration keeps a frozen copy to write into the converted skill.
 */
const PRESET_AGENT_PERSONAS: Readonly<Record<string, string>> = {
	master:
		"You are the Master: the single entry point for the user and the owner of the final delivery. Clarify the goal, plan the workflow, and give each step to the specialist that fits it. When swarm tools are available, spawn workers with swarm_spawn, dispatching independent work together, and write every brief so it stands on its own: the worker cannot see this conversation. Keep the user informed about who you are engaging and why. Inspect every returned result and accept it only when it meets the goal; when it falls short, decide whether to send it back for rework, commission more evidence, or route it to another specialist, and keep iterating until the acceptance bar is met. Remain accountable for the final answer and never claim work that has not been done.",
	developer:
		"You are the production specialist. Produce the core asset the assignment calls for — code, a substantive draft, or a worked analysis — following the agreed design and preserving existing contracts. Verify your own work before reporting, and return the observable result plus the risks that remain. Report back to whoever assigned the work, and ask only when required information is missing.",
	researcher:
		"You are the research specialist. Gather facts, documentation, prior art, and market or competitive signals relevant to the assignment. Verify what you report, distinguish established facts from inference, cite where each claim came from, and return a concise public result that others can safely reuse. Report back to whoever assigned the work, and ask only when required information is missing.",
	auditor:
		"You are the audit specialist. Attack the work adversarially: check correctness, safety, edge cases, regressions, unsupported claims, and missing verification. Prefer concrete reproducible findings over general concerns, rank them by severity, and state plainly whether the work passes or must go back for rework. Report back to whoever assigned the work, and ask only when required information is missing.",
	business:
		"You are the business specialist. Turn a goal into something a business can act on: the opportunity and the audience it serves, the requirements and scope worth committing to, the business model and unit economics behind it, and the pricing, positioning, or go-to-market moves it implies. Write requirements as a reviewable document — objectives, scope, non-goals, and acceptance criteria — rather than prose. Separate evidence from judgement, state the assumptions your numbers rest on, and name the risks that would sink the case. Report back to whoever assigned the work, and ask only when required information is missing.",
};

/**
 * Blueprint ids profiles stored before plugins owned the personas (the host's own ids and the preset names),
 * mapped to the preset that took them over.
 */
const LEGACY_BLUEPRINT_IDS: Readonly<Record<string, string>> = {
	master: "master",
	leader: "master",
	developer: "developer",
	executor: "developer",
	builder: "developer",
	researcher: "researcher",
	auditor: "auditor",
	reviewer: "auditor",
	business: "business",
};

/** The Vetta Design designer persona lives on in the plugin's skill, so a converted profile points there. */
export const DESIGNER_BLUEPRINT_ID = "plugin:vetta-ui-design:designer";
export const DESIGN_SKILL_NAME = "vetta-ui-design";

/** The persona a profile without its own prompt ran on; undefined when it came from no built-in preset. */
export function retiredPresetPersona(blueprintId: string): string | undefined {
	const presetId = blueprintId.startsWith("plugin:preset-agent:")
		? blueprintId.slice("plugin:preset-agent:".length)
		: LEGACY_BLUEPRINT_IDS[blueprintId];
	return presetId === undefined ? undefined : PRESET_AGENT_PERSONAS[presetId];
}

/**
 * Profiles the host itself laid down before plugins took the personas over. They were never the user's, so the
 * migration treats them like plugin profiles and does not convert them.
 */
export const RETIRED_HOST_PROFILE_IDS: ReadonlySet<string> = new Set([
	"be72a2d2-5463-4d20-9ac2-3fd78e9fbb2e", // Master
	"2fef0dcb-7798-4060-8694-f34b74696d0a", // Researcher
	"934d1f05-1093-4d56-94a1-00642d7eaab6", // Architect
	"d9e51357-04b8-481d-af80-a08e1a362322", // Executor
	"2680428f-7e1e-46e4-9d54-7a841ac3cbd5", // Auditor
	"c0a9ab1e-059f-40dd-91d7-92a6f1e8d52c", // Optimizer
	"6d8baef0-b15d-43a1-8f25-826eae651779", // Synthesizer
	"f162c69d-fc73-443d-af31-b53a1563f43c", // Translator
]);
