import type { PluginOfficialSkillInfo, PluginOfficialSwarmSkill } from "@vetta-org/plugin-sdk";
import { describe, expect, it } from "vitest";
import { registerSkillsActions } from "./skills";
import { registerSwarmSkillsActions } from "./swarm-skills";

type Registered = {
	id: string;
	effect: string;
	approval?: { presentationByOperation?: Record<string, string> };
	handler: (args: { input: unknown; signal: AbortSignal }) => Promise<unknown>;
	assertReady?: (args: { input: unknown; signal: AbortSignal }) => Promise<void>;
};

/** 按宿主语义实现的内存技能目录：内置「蜂巢」只读，新建不覆盖同名技能。 */
function createHost() {
	const skills = new Map<string, PluginOfficialSwarmSkill | PluginOfficialSkillInfo>([
		["swarm", { name: "swarm", description: "Use the swarm", color: 0, body: "Playbook.", content: "", builtin: true }],
		["review", { name: "review", description: "Review code", source: "user", type: "skill" }],
	]);
	const isSwarm = (skill: unknown): skill is PluginOfficialSwarmSkill =>
		typeof skill === "object" && skill !== null && "color" in skill;
	const official = {
		skills: {
			list: async (): Promise<PluginOfficialSkillInfo[]> =>
				[...skills.values()].map((skill) =>
					isSwarm(skill)
						? { name: skill.name, description: skill.description, source: "user", type: "skill", swarm: { color: skill.color } }
						: skill,
				),
			readSwarm: async (name: string) => {
				const skill = skills.get(name);
				return isSwarm(skill) ? skill : null;
			},
			createSwarm: async (draft: { name: string; description: string; color?: number; body: string }) => {
				const skill = { ...draft, color: draft.color ?? 7, content: "", builtin: false };
				skills.set(draft.name, skill);
				return skill;
			},
			updateSwarm: async (patch: { name: string; description?: string; color?: number; body?: string }) => {
				const skill = { ...(skills.get(patch.name) as PluginOfficialSwarmSkill), ...patch };
				skills.set(patch.name, skill);
				return skill;
			},
			deleteSwarm: async (name: string) => {
				const skill = skills.get(name) as PluginOfficialSwarmSkill;
				skills.delete(name);
				return { name, description: skill.description };
			},
		},
	};
	const registered: Registered[] = [];
	const ctx = { official, appActions: { register: (def: Registered) => registered.push(def) } } as never;
	registerSkillsActions(ctx);
	registerSwarmSkillsActions(ctx);
	const action = (id: string): Registered => {
		const found = registered.find((item) => item.id === id);
		if (!found) throw new Error(`missing ${id}`);
		return found;
	};
	return { skills, action };
}

const signal = new AbortController().signal;

async function rejection(run: () => Promise<unknown>): Promise<{ code?: string; message: string }> {
	try {
		await run();
	} catch (error) {
		return error as { code?: string; message: string };
	}
	throw new Error("expected a rejection");
}

describe("swarm skill actions", () => {
	it("needs approval for every write and shows the matching approval view per operation", () => {
		const { action } = createHost();
		const manage = action("swarm-skills.manage");

		expect(manage.effect).toBe("write");
		expect(manage.approval?.presentationByOperation).toEqual({
			create: "swarm-skills.create",
			update: "swarm-skills.update",
			delete: "swarm-skills.delete",
		});
		expect(action("swarm-skills.query").effect).toBe("read");
	});

	it("creates, reads, updates, and deletes a swarm skill once ready-checks pass", async () => {
		const { skills, action } = createHost();
		const manage = action("swarm-skills.manage");
		const create = { operation: "create", name: "relay", description: "Relay work", color: 3, body: "Split it." };

		await manage.assertReady?.({ input: create, signal });
		await manage.handler({ input: create, signal });
		const read = await action("swarm-skills.query").handler({ input: { operation: "read", name: "relay" }, signal });
		const update = { operation: "update", name: "relay", color: 9 };
		await manage.assertReady?.({ input: update, signal });
		await manage.handler({ input: update, signal });
		const updatedColor = (skills.get("relay") as PluginOfficialSwarmSkill).color;
		const remove = { operation: "delete", name: "relay" };
		await manage.assertReady?.({ input: remove, signal });
		const deleted = await manage.handler({ input: remove, signal });

		expect(read).toMatchObject({ name: "relay", color: 3, body: "Split it." });
		expect(updatedColor).toBe(9);
		expect(deleted).toEqual({ operation: "delete", name: "relay", description: "Relay work" });
		expect(skills.has("relay")).toBe(false);
	});

	it("refuses a duplicate name before any approval is shown", async () => {
		const { skills, action } = createHost();
		const input = { operation: "create", name: "review", description: "Other", body: "Other." };

		const error = await rejection(async () => action("swarm-skills.manage").assertReady?.({ input, signal }));

		expect(error.code).toBe("SWARM_SKILL_EXISTS");
		expect(error.message).toContain("No approval was shown");
		expect(skills.get("review")).toMatchObject({ description: "Review code" });
	});

	it("keeps the built-in swarm read-only and reports regular or missing skills as not found", async () => {
		const { action } = createHost();
		const manage = action("swarm-skills.manage");

		const builtin = await rejection(async () =>
			manage.assertReady?.({ input: { operation: "update", name: "swarm", body: "Mine." }, signal }),
		);
		const builtinDelete = await rejection(async () =>
			manage.assertReady?.({ input: { operation: "delete", name: "swarm" }, signal }),
		);
		const regular = await rejection(async () =>
			manage.assertReady?.({ input: { operation: "delete", name: "review" }, signal }),
		);

		expect([builtin.code, builtinDelete.code, regular.code]).toEqual([
			"SWARM_SKILL_READONLY",
			"SWARM_SKILL_READONLY",
			"ACTION_NOT_FOUND",
		]);
	});

	it("filters the skill list by the swarm marker", async () => {
		const { action } = createHost();
		const query = action("skills.query");

		const swarmOnly = (await query.handler({ input: { operation: "list", swarm: true }, signal })) as { name: string }[];
		const regularOnly = (await query.handler({ input: { operation: "list", swarm: false }, signal })) as {
			name: string;
		}[];

		expect(swarmOnly.map((skill) => skill.name)).toEqual(["swarm"]);
		expect(regularOnly.map((skill) => skill.name)).toEqual(["review"]);
	});

	it("explains usage, approval, and the CLI entry in help", async () => {
		const { action } = createHost();

		const help = (await action("swarm-skills.query").handler({ input: { operation: "help" }, signal })) as {
			guidance: string;
		};

		expect(help.guidance).toContain("vetta action run swarm-skills.manage");
		expect(help.guidance).toContain("ACTION_REJECTED");
		expect(help.guidance).toContain("disable-model-invocation: true");
	});
});
