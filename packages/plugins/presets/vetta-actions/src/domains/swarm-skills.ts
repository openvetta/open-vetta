import {
	type PluginAppActionExample,
	PluginAppActionError,
	type PluginContext,
	type PluginJsonSchema,
} from "@vetta-org/plugin-sdk";
import { throwEntityNotFound } from "../action-errors";
import { createVettaActionRegistrar } from "../action-usage";

/**
 * 蜂巢技能（docs/swarm/swarm-skills.md）：用户用 `/` 显式调用、决定怎么派工蜂的打法。
 * 写入由宿主执行：校验 frontmatter、强制 disable-model-invocation 与合法颜色、刷新技能目录；
 * 新建、修改、删除都要用户在审批里看过完整内容 / 差异 / 名字与说明后才写。
 */

type SwarmSkillsQueryInput = { operation: "help" } | { operation: "read"; name: string };
type SwarmSkillsManageInput =
	| { operation: "create"; name: string; description: string; color?: number; body: string }
	| { operation: "update"; name: string; description?: string; color?: number; body?: string }
	| { operation: "delete"; name: string };

const nameSchema = { type: "string", pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: 64 } as const;
const descriptionSchema = { type: "string", minLength: 1, maxLength: 1024, pattern: "\\S" } as const;
const colorSchema = { type: "integer", minimum: 0, maximum: 15 } as const;
const bodySchema = { type: "string", minLength: 1, pattern: "\\S" } as const;

const querySchema: PluginJsonSchema = {
	type: "object",
	oneOf: [
		{ properties: { operation: { const: "help" } }, required: ["operation"], additionalProperties: false },
		{
			properties: { operation: { const: "read" }, name: nameSchema },
			required: ["operation", "name"],
			additionalProperties: false,
		},
	],
};

const manageSchema: PluginJsonSchema = {
	type: "object",
	oneOf: [
		{
			properties: {
				operation: { const: "create" },
				name: nameSchema,
				description: descriptionSchema,
				color: colorSchema,
				body: bodySchema,
			},
			required: ["operation", "name", "description", "body"],
			additionalProperties: false,
		},
		{
			properties: {
				operation: { const: "update" },
				name: nameSchema,
				description: descriptionSchema,
				color: colorSchema,
				body: bodySchema,
			},
			required: ["operation", "name"],
			anyOf: [{ required: ["description"] }, { required: ["color"] }, { required: ["body"] }],
			additionalProperties: false,
		},
		{
			properties: { operation: { const: "delete" }, name: nameSchema },
			required: ["operation", "name"],
			additionalProperties: false,
		},
	],
};

const queryExamples: PluginAppActionExample<SwarmSkillsQueryInput>[] = [
	{ description: "Show how to manage swarm skills", input: { operation: "help" } },
	{ description: "Read a swarm skill", input: { operation: "read", name: "parallel-research" } },
];
const manageExamples: PluginAppActionExample<SwarmSkillsManageInput>[] = [
	{
		description: "Create a swarm skill",
		input: {
			operation: "create",
			name: "parallel-research",
			description: "Several read-only workers research in parallel; a verifier cross-checks before the summary.",
			color: 5,
			body: "# Parallel research\n\nSplit the question into independent sources...",
		},
	},
	{ description: "Change a swarm skill's color", input: { operation: "update", name: "parallel-research", color: 2 } },
	{ description: "Delete a swarm skill", input: { operation: "delete", name: "parallel-research" } },
];

const GUIDANCE = [
	"A swarm skill is a saved playbook for how the queen runs a swarm. Only the user can invoke one, with /<name>; the model never picks it on its own.",
	"List swarm skills: skills.query {\"operation\":\"list\",\"swarm\":true}. Read one: swarm-skills.query {\"operation\":\"read\",\"name\":\"...\"}.",
	'Create: swarm-skills.manage {"operation":"create","name":"kebab-case","description":"...","color":0-15,"body":"Markdown playbook"}. color picks a worker bee from the 16-color palette; omit it to derive one from the name. The host writes ~/.vetta/skills/<name>/SKILL.md with disable-model-invocation: true and fails if any skill already has that name.',
	'Update: swarm-skills.manage {"operation":"update","name":"...", plus any of description/color/body}. Delete: {"operation":"delete","name":"..."}.',
	"Every create, update, and delete waits for the user to approve it in Vetta (they see the full file, the diff, or the name and description). A rejection exits non-zero with ACTION_REJECTED and writes nothing; do not retry. The built-in swarm skill is read-only.",
	'From a shell: vetta action run swarm-skills.manage \'{"operation":"create",...}\'.',
].join("\n");

function throwSwarmSkillError(code: string, message: string, details: Record<string, string>): never {
	throw new PluginAppActionError(code, `${message} No approval was shown.`, details);
}

export function registerSwarmSkillsActions(ctx: PluginContext): void {
	const register = createVettaActionRegistrar(ctx, "swarmSkills");
	register<SwarmSkillsQueryInput>({
		id: "swarm-skills.query",
		publicId: "swarm-skills.query",
		title: "%action.swarm-skills.query.title%",
		summary: "%action.swarm-skills.query.summary%",
		description:
			'Object argument; operation is "help" or "read". read returns the swarm skill\'s description, color, body, and full SKILL.md. To list swarm skills, call skills.query with {"operation":"list","swarm":true}.',
		keywords: ["蜂巢技能", "蜂巢", "蜂群", "swarm", "swarm skill", "playbook", "打法"],
		effect: "read",
		inputSchema: querySchema,
		examples: queryExamples,
		handler: async ({ input }) => {
			if (input.operation === "help") {
				return {
					guidance: GUIDANCE,
					actions: [
						{ id: "swarm-skills.query", inputSchema: querySchema, examples: queryExamples },
						{ id: "swarm-skills.manage", inputSchema: manageSchema, examples: manageExamples },
					],
				};
			}
			const skill = await ctx.official.skills.readSwarm(input.name);
			if (!skill) {
				throwEntityNotFound({
					operation: input.operation,
					entity: "swarm skill",
					idField: "name",
					id: input.name,
					queryAction: "skills.query",
					queryExample: { operation: "list", swarm: true },
					resultIdPath: "items[].name",
					availableIds: [],
				});
			}
			return skill;
		},
	});
	register<SwarmSkillsManageInput>({
		id: "swarm-skills.manage",
		publicId: "swarm-skills.manage",
		title: "%action.swarm-skills.manage.title%",
		summary: "%action.swarm-skills.manage.summary%",
		description:
			'Object argument; operation is "create", "update", or "delete". Every call waits for the user\'s approval in Vetta. Call swarm-skills.query {"operation":"help"} for the file format and rules.',
		keywords: ["蜂巢技能", "蜂巢", "蜂群", "swarm", "swarm skill", "新建", "修改", "删除", "create", "update", "delete"],
		effect: "write",
		approval: {
			defaultPresentation: "swarm-skills.create",
			presentations: [
				{
					id: "swarm-skills.create",
					title: "Confirm new swarm skill",
					description: "Show the full SKILL.md that will be written.",
				},
				{
					id: "swarm-skills.update",
					title: "Confirm swarm skill change",
					description: "Show the difference from the current SKILL.md.",
				},
				{
					id: "swarm-skills.delete",
					title: "Confirm swarm skill deletion",
					description: "Show the name and description of the swarm skill to delete.",
				},
			],
			presentationByOperation: {
				create: "swarm-skills.create",
				update: "swarm-skills.update",
				delete: "swarm-skills.delete",
			},
		},
		inputSchema: manageSchema,
		examples: manageExamples,
		assertReady: async ({ input }) => {
			if (input.operation === "create") {
				const taken = (await ctx.official.skills.list()).some((skill) => skill.name === input.name);
				if (taken) {
					throwSwarmSkillError("SWARM_SKILL_EXISTS", `A skill named "${input.name}" already exists; choose another name.`, {
						name: input.name,
					});
				}
				return;
			}
			const skill = await ctx.official.skills.readSwarm(input.name);
			if (!skill) {
				const swarmSkills = (await ctx.official.skills.list()).filter((item) => item.swarm !== undefined);
				throwEntityNotFound({
					operation: input.operation,
					entity: "swarm skill",
					idField: "name",
					id: input.name,
					queryAction: "skills.query",
					queryExample: { operation: "list", swarm: true },
					resultIdPath: "items[].name",
					availableIds: swarmSkills.map((item) => item.name),
				});
			}
			if (skill.builtin) {
				throwSwarmSkillError(
					"SWARM_SKILL_READONLY",
					`"${input.name}" is a built-in swarm skill and cannot be changed or deleted. Create a copy under a new name instead.`,
					{ name: input.name },
				);
			}
		},
		handler: async ({ input }) => {
			if (input.operation === "create") {
				const { operation: _operation, ...draft } = input;
				return { operation: input.operation, skill: await ctx.official.skills.createSwarm(draft) };
			}
			if (input.operation === "update") {
				const { operation: _operation, ...patch } = input;
				return { operation: input.operation, skill: await ctx.official.skills.updateSwarm(patch) };
			}
			return { operation: input.operation, ...(await ctx.official.skills.deleteSwarm(input.name)) };
		},
	});
}
