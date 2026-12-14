// @vitest-environment jsdom
/**
 * 调度「任务正文」预览卡与编辑弹窗测试：
 * - 正文/占位提示在左、编辑按钮在右，同一行首行对齐；卡片高度随内容走，不被 dialogMinHeight/promptMinHeight 撑高
 * - 点击「编辑」打开弹窗，弹窗内的编辑器才使用 dialogMinHeight，修改后点完成回写并关闭
 * - 在调度页表单（SchedulerTaskFields）与调度审批表单（SchedulerApprovalFields）中共用均正常
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AutomationPromptField } from "./AutomationPromptField";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@shared/components/RendererMarkdownContent", () => ({
	RendererMarkdownContent: ({ text }: { text: string }) => <div className="markdown-body">{text}</div>,
}));

vi.mock("@domains/conversation/components/SkillPromptArea", () => ({
	SkillPromptArea: ({
		prompt,
		onPromptChange,
		minHeight,
	}: {
		prompt: string;
		onPromptChange: (value: string) => void;
		minHeight?: number;
	}) => (
		<textarea
			aria-label="prompt-editor"
			data-min-height={String(minHeight ?? "")}
			value={prompt}
			onChange={(event) => onPromptChange(event.target.value)}
		/>
	),
}));

afterEach(cleanup);

function ControlledPromptField({
	initialPrompt,
	dialogMinHeight = 240,
}: {
	initialPrompt: string;
	dialogMinHeight?: number;
}): JSX.Element {
	const [prompt, setPrompt] = useState(initialPrompt);
	return (
		<AutomationPromptField
			prompt={prompt}
			skill={null}
			placeholder="请输入任务正文"
			dialogMinHeight={dialogMinHeight}
			onChange={(next) => setPrompt(next)}
		/>
	);
}

describe("AutomationPromptField", () => {
	it("正文在左、编辑按钮在右同卡首行对齐，外部预览卡不应用 dialogMinHeight", () => {
		const { container } = render(<ControlledPromptField initialPrompt="每日汇总昨日提交记录" dialogMinHeight={320} />);

		const card = container.firstElementChild as HTMLElement;
		const editButton = screen.getByRole("button", { name: "form.promptEdit" });
		const preview = screen.getByText("每日汇总昨日提交记录");

		expect(card.className).toContain("flex");
		expect(card.className).toContain("items-start");
		expect(card.style.minHeight).toBe("");
		expect(card.children).toHaveLength(2);
		expect(card.children[0]?.contains(preview)).toBe(true);
		expect(card.children[1]).toBe(editButton);
	});

	it("空态时占位按钮与右侧编辑按钮同卡首行对齐，点击编辑弹窗才接收 dialogMinHeight 并可回写正文", () => {
		const { container } = render(<ControlledPromptField initialPrompt="" dialogMinHeight={280} />);

		const card = container.firstElementChild as HTMLElement;
		const placeholderButton = screen.getByRole("button", { name: "请输入任务正文" });
		const editButton = screen.getByRole("button", { name: "form.promptEdit" });

		expect(card.style.minHeight).toBe("");
		expect(card.children[0]?.contains(placeholderButton)).toBe(true);
		expect(card.children[1]).toBe(editButton);

		fireEvent.click(editButton);

		const editor = screen.getByLabelText("prompt-editor") as HTMLTextAreaElement;
		expect(editor.getAttribute("data-min-height")).toBe("280");

		fireEvent.change(editor, { target: { value: "第一行说明\n第二行补充" } });
		fireEvent.click(screen.getByRole("button", { name: "form.promptDone" }));

		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.getByText(/第一行说明/)).toBeTruthy();
		expect(screen.getByText(/第二行补充/)).toBeTruthy();
	});

	it("带 skill 徽标时徽标与正文同在左侧，编辑按钮仍停在右侧首行", () => {
		const { container } = render(
			<AutomationPromptField
				prompt="检查今日告警"
				skill={{ type: "skill", name: "ops-check", alias: "巡检技能" }}
				placeholder="请输入任务正文"
				dialogMinHeight={240}
				onChange={() => undefined}
			/>,
		);

		const card = container.firstElementChild as HTMLElement;
		const skillChip = screen.getByText("巡检技能");
		const preview = screen.getByText("检查今日告警");
		const editButton = screen.getByRole("button", { name: "form.promptEdit" });

		expect(card.children).toHaveLength(2);
		expect(card.children[0]?.contains(skillChip)).toBe(true);
		expect(card.children[0]?.contains(preview)).toBe(true);
		expect(card.children[1]).toBe(editButton);
	});
});
