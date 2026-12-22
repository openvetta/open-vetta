export type {
	LoadSkillsFromDirOptions,
	LoadSkillsOptions,
	LoadSkillsResult,
	Skill,
	SkillFrontmatter,
	SkillProvenance,
} from "./contracts.js";
export { loadSkills, loadSkillsFromDir } from "./discovery.js";
export { formatSkillsForPrompt } from "./prompt.js";
export {
	parseSwarmSkillColor,
	readSwarmSkillMarker,
	resolveSwarmSkillColor,
	SWARM_SKILL_COLOR_COUNT,
	SWARM_SKILL_METADATA_KEY,
	type SwarmSkillMarker,
	swarmSkillColorForName,
} from "./swarm-marker.js";
export {
	createInvokeSkillTool,
	createInvokeSkillToolRegistration,
	INVOKE_SKILL_TOOL_CATEGORY,
	INVOKE_SKILL_TOOL_DESCRIPTION,
	INVOKE_SKILL_TOOL_SCOPES,
	type InvokeSkillToolDetails,
	type InvokeSkillToolInput,
	InvokeSkillToolInputSchema,
	type InvokeSkillToolOptions,
	type InvokeSkillToolRegistrationOptions,
} from "./tool/index.js";
