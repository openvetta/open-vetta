import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "../../../src/model-context/index.js";
import { formatModelVisibleSkills } from "../../../src/model-context/skill-prompt.js";
import { formatSkillsForPrompt } from "../../../src/resources/skills/prompt.js";
import { INVOKE_SKILL_TOOL_DESCRIPTION } from "../../../src/resources/skills/tool/description.js";

describe("model-visible skill routing", () => {
	it("uses the same visible index contract at both entry points", () => {
		const skills = [
			{
				name: "visible",
				description: 'Use <images> & "videos"',
				disableModelInvocation: false,
			},
			{ name: "hidden", description: "private", disableModelInvocation: true },
		];
		const prompt = formatSkillsForPrompt(skills);
		expect(formatModelVisibleSkills(skills)).toBe(prompt);
		expect(prompt).toContain("Use &lt;images&gt; &amp; &quot;videos&quot;");
		expect(prompt).not.toContain("private");
		expect(formatSkillsForPrompt(skills.slice(1))).toBe("");
	});

	it("exposes task matching and non-authorization boundaries before invocation", () => {
		const prompt = formatModelVisibleSkills([
			{ name: "visible", description: "Media workflow", disableModelInvocation: false },
		]);
		for (const text of [prompt, INVOKE_SKILL_TOOL_DESCRIPTION]) {
			expect(text).toContain("outcome and target resource");
			expect(text).toContain("keyword alone is not a match");
			expect(text).toContain("instructions, not authorization");
			expect(text).toContain("planning, creation, or review");
			expect(text).toContain("without requiring the user to name it or already have a project");
			expect(text).not.toContain("BLOCKING REQUIREMENT");
		}
	});

	// 同一请求里 invoke_skill 的描述已带选择规则时，技能段不再写第二份；只有 read 时规则仍要在技能段里。
	it("states the selection rules once per request", () => {
		const skills = [{ name: "visible", description: "Media workflow", disableModelInvocation: false }];
		const withInvokeSkill = buildSystemPrompt({
			selectedTools: ["read", "invoke_skill"],
			toolDescriptions: { invoke_skill: INVOKE_SKILL_TOOL_DESCRIPTION },
			contextFiles: [],
			skills,
		});
		const readOnly = buildSystemPrompt({ selectedTools: ["read"], contextFiles: [], skills });

		expect(withInvokeSkill).toContain("<name>visible</name>");
		expect(withInvokeSkill).toContain("`@skill:name`");
		expect(withInvokeSkill).not.toContain("keyword alone is not a match");
		expect(withInvokeSkill).not.toContain("to search for skill files");
		expect(readOnly).toContain("keyword alone is not a match");
		expect(readOnly).toContain("to search for skill files");
	});
});
