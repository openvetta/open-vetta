import { describe, expect, it } from "vitest";
import type { CodingAgentPromptResourceSource } from "../../runtime-contracts/index.js";
import { AdmittedPromptResources } from "./admitted-prompt-resources.js";

interface TestSkill {
	readonly name: string;
	readonly filePath: string;
	readonly baseDir: string;
	readonly description: string;
	readonly source: string;
}

function skill(name: string): TestSkill {
	return {
		name,
		filePath: `/skills/${name}/SKILL.md`,
		baseDir: `/skills/${name}`,
		description: name,
		source: "user",
	};
}

function createSource(initial: readonly TestSkill[], options: { readonly blockFirstRefresh?: boolean } = {}) {
	let skills = initial.map((item) => ({ ...item }));
	let pendingGate: (() => void) | undefined;
	let blockNext = options.blockFirstRefresh === true;
	const source = {
		getAgentsFiles: () => ({ agentsFiles: [] }),
		getAppendSystemPrompt: () => [],
		getSkills: () => ({ skills: skills.map((item) => ({ ...item })), diagnostics: [] }),
		getSystemPrompt: () => "base",
		refreshContextResourcesIfChanged: async () => false,
		refreshSkillsIfChanged: async () => {
			if (blockNext) {
				blockNext = false;
				await new Promise<void>((resolve) => {
					pendingGate = resolve;
				});
			}
			skills = [{ ...skill("updated") }];
			return true;
		},
		setRuntimeSkillPaths: async (paths: readonly string[]) => {
			skills = [{ ...skill(paths[0] ?? "reconfigured") }];
		},
	} as unknown as CodingAgentPromptResourceSource;
	return {
		source,
		releaseRefresh(): void {
			pendingGate?.();
			pendingGate = undefined;
		},
	};
}

describe("AdmittedPromptResources", () => {
	it("deferred 刷新不阻塞本轮，后台结果从下一次 admission 生效", async () => {
		const raw = createSource([skill("initial")], { blockFirstRefresh: true });
		const admitted = new AdmittedPromptResources(raw.source, { deferredRefresh: true });

		expect(admitted.source.getSkills().skills.map((item) => item.name)).toEqual(["initial"]);

		await admitted.refresh();
		expect(admitted.source.getSkills().skills.map((item) => item.name)).toEqual(["initial"]);

		raw.releaseRefresh();
		await new Promise((resolve) => setTimeout(resolve, 0));
		// 后台扫描已完成，但运行中的资源视图仍保持旧快照。
		expect(admitted.source.getSkills().skills.map((item) => item.name)).toEqual(["initial"]);

		await admitted.refresh();
		expect(admitted.source.getSkills().skills.map((item) => item.name)).toEqual(["updated"]);
	});

	it("blocking 刷新在 admission 内完成后立即生效", async () => {
		const raw = createSource([skill("initial")]);
		const admitted = new AdmittedPromptResources(raw.source);

		await admitted.refresh();
		expect(admitted.source.getSkills().skills.map((item) => item.name)).toEqual(["updated"]);
	});

	it("插件重配后丢弃仍在扫描的旧后台结果", async () => {
		const raw = createSource([skill("initial")], { blockFirstRefresh: true });
		const admitted = new AdmittedPromptResources(raw.source, { deferredRefresh: true });

		await admitted.refresh();
		await admitted.source.setRuntimeSkillPaths([], undefined);
		expect(admitted.source.getSkills().skills.map((item) => item.name)).toEqual(["reconfigured"]);

		raw.releaseRefresh();
		await new Promise((resolve) => setTimeout(resolve, 0));
		await admitted.refresh();
		expect(admitted.source.getSkills().skills.map((item) => item.name)).toEqual(["reconfigured"]);
	});
});
