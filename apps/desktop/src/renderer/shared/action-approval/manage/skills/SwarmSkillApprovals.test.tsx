// @vitest-environment jsdom
/** Agent 请求写蜂巢技能 → 用户在审批里看到完整文件 / 差异 / 名字与说明 → 批准或拒绝。 */
import type { SwarmSkillDocument, SwarmSkillWritePreview, SwarmSkillWriteRequest } from "@preload/api";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let pending: { presentation: string; input: unknown } | null = null;
let decisions: string[] = [];
let previewRequests: SwarmSkillWriteRequest[] = [];
let preview: (request: SwarmSkillWriteRequest) => Promise<SwarmSkillWritePreview>;
let stored: SwarmSkillDocument | null = null;

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, string>) => (values ? `${key} ${JSON.stringify(values)}` : key),
	}),
}));
vi.mock("../../useActionApproval", () => ({
	useActionApproval: (presentation: string) =>
		pending?.presentation === presentation
			? {
					request: { approvalId: "a1", permission: "skills.write", input: pending.input },
					responding: false,
					error: null,
					countdown: { formatted: "" },
					approve: () => decisions.push("approved"),
					reject: () => decisions.push("rejected"),
				}
			: null,
}));

const { SwarmSkillCreateApproval, SwarmSkillDeleteApproval, SwarmSkillUpdateApproval } = await import(
	"./SwarmSkillApprovals"
);

function Presenters(): JSX.Element {
	return (
		<>
			<SwarmSkillCreateApproval />
			<SwarmSkillUpdateApproval />
			<SwarmSkillDeleteApproval />
		</>
	);
}

const CREATED = '---\nname: relay\ndescription: Relay\ndisable-model-invocation: true\nmetadata:\n  vetta-swarm: "4"\n---\n\nGo.\n';

beforeEach(() => {
	decisions = [];
	previewRequests = [];
	stored = null;
	preview = async (request) => ({ name: request.name, before: null, after: CREATED, color: 4 });
	(window as unknown as { vetta: unknown }).vetta = {
		skills: {
			previewSwarmWrite: (request: SwarmSkillWriteRequest) => {
				previewRequests.push(request);
				return preview(request);
			},
			readSwarm: async () => stored,
		},
	};
});
afterEach(() => {
	cleanup();
	pending = null;
});

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("蜂巢技能写入审批", () => {
	it("新建：展示主进程要写入的完整文件，批准后才放行", async () => {
		pending = {
			presentation: "swarm-skills.create",
			input: { operation: "create", name: "relay", description: "Relay", body: "Go." },
		};
		render(<Presenters />);

		expect((await screen.findByText(/vetta-swarm: "4"/)).textContent).toBe(CREATED);
		expect(screen.getByText("/relay")).toBeTruthy();
		expect(previewRequests).toEqual([{ operation: "create", name: "relay", description: "Relay", body: "Go." }]);

		await userEvent.click(button("manageApproval.swarmSkills.ops.create.confirm"));
		expect(decisions).toEqual(["approved"]);
	});

	it("修改：按行展示删去与新增的内容", async () => {
		preview = async (request) => ({
			name: request.name,
			before: "---\nname: relay\n---\n\nOld body.\n",
			after: "---\nname: relay\n---\n\nNew body.\n",
			color: 4,
		});
		pending = { presentation: "swarm-skills.update", input: { operation: "update", name: "relay", body: "New body." } };
		render(<Presenters />);

		await screen.findByText("New body.");
		const rows = [...document.body.querySelectorAll(".font-mono > div")].map((row) => row.textContent);
		expect(rows).toEqual([" ---", " name: relay", " ---", " ", "-Old body.", "+New body."]);
	});

	it("预览失败（例如已有同名技能）时只能拒绝", async () => {
		preview = async () => {
			throw new Error("[SWARM_SKILL_EXISTS] taken");
		};
		pending = {
			presentation: "swarm-skills.create",
			input: { operation: "create", name: "review", description: "Mine", body: "Mine." },
		};
		render(<Presenters />);

		expect(await screen.findByText(/SWARM_SKILL_EXISTS/)).toBeTruthy();
		expect(button("manageApproval.swarmSkills.ops.create.confirm").disabled).toBe(true);
		await userEvent.click(screen.getByRole("button", { name: /actionApproval\.reject/ }));
		expect(decisions).toEqual(["rejected"]);
	});

	it("删除：展示名字与说明；内置技能不能批准删除", async () => {
		stored = {
			name: "relay",
			description: "Hand work from bee to bee",
			color: 4,
			body: "Go.",
			content: CREATED,
			builtin: false,
		};
		pending = { presentation: "swarm-skills.delete", input: { operation: "delete", name: "relay" } };
		render(<Presenters />);

		expect(await screen.findByText("Hand work from bee to bee")).toBeTruthy();
		expect(button("manageApproval.swarmSkills.ops.delete.confirm").disabled).toBe(false);
		cleanup();

		stored = { ...stored, name: "swarm", builtin: true };
		pending = { presentation: "swarm-skills.delete", input: { operation: "delete", name: "swarm" } };
		render(<Presenters />);
		await screen.findByText("/swarm");
		expect(button("manageApproval.swarmSkills.ops.delete.confirm").disabled).toBe(true);
	});
});
