// @vitest-environment jsdom
/**
 * 自动化表单的智能体选择：目录加载/失败重试、已选智能体保留、显示条件与审批隐藏时的请求边界。
 */
import type { AgentProfile } from "@/shared/agent-profiles";
import { resetAgentProfileDirectoryForTest } from "@shared/agent-teams/agent-profile-directory";
import { agentProfileFixture } from "@shared/agent-teams/agent-profile-fixture.testing";
import { type AutomationDraft, emptyAutomationDraft } from "@domains/scheduler/automation-draft";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { type ReactNode, useState } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import automationZh from "../../../../shared/i18n/locales/zh/automation.json";
import { SchedulerTaskFields } from "./SchedulerTaskFields";

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@shared/components/ModelSelect", () => ({ ModelSelect: () => null }));
vi.mock("./AutomationPromptField", () => ({ AutomationPromptField: () => null }));
vi.mock("./schedule-picker/ScheduleEditorView", () => ({ ScheduleEditorView: () => null }));
vi.mock("@vetta-org/theme-ui/settings", () => ({
	MotionSelect: ({
		value,
		onValueChange,
		options,
		disabled,
		"aria-label": ariaLabel,
	}: {
		value: string;
		onValueChange: (value: string) => void;
		options: readonly { readonly value: string; readonly label: ReactNode; readonly disabled?: boolean }[];
		disabled?: boolean;
		"aria-label"?: string;
	}) => (
		<select
			aria-label={ariaLabel}
			value={value}
			disabled={disabled}
			onChange={(event) => onValueChange(event.currentTarget.value)}
		>
			{options.map((option) => (
				<option key={option.value} value={option.value} disabled={option.disabled}>
					{option.label}
				</option>
			))}
		</select>
	),
}));

const i18n = createInstance();
await i18n.init({
	lng: "zh",
	resources: { zh: { automation: automationZh } },
	interpolation: { escapeValue: false },
});

function draftWith(patch: Partial<AutomationDraft> = {}): AutomationDraft {
	return {
		...emptyAutomationDraft({ conversationCwd: "C:/workspace", template: "t", now: 0 }),
		name: "Daily",
		prompt: "Summarize",
		projectCwd: "C:/workspace",
		...patch,
	};
}

function installApi(list: () => Promise<readonly AgentProfile[]>): void {
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			agentProfiles: {
				list,
				onChanged: () => () => {},
			},
			webhook: { list: vi.fn(async () => []) },
			session: { listSessions: vi.fn(async () => []) },
		},
	});
}

function FieldsHarness({
	initial,
	showAgent = true,
}: {
	initial: AutomationDraft;
	showAgent?: boolean;
}): JSX.Element {
	const [draft, setDraft] = useState(initial);
	return (
		<I18nextProvider i18n={i18n}>
			<SchedulerTaskFields value={draft} onChange={setDraft} showAgent={showAgent} />
		</I18nextProvider>
	);
}

afterEach(() => {
	cleanup();
	resetAgentProfileDirectoryForTest();
});

describe("scheduler task fields agent", () => {
	it("shows a failure with retry that restores the agent list and keeps the saved agent", async () => {
		const profiles = agentProfileFixture();
		const researcher = profiles.find((agent) => agent.name === "Researcher");
		if (!researcher) throw new Error("missing Researcher fixture");
		let rejectFirst!: (reason: Error) => void;
		const first = new Promise<readonly AgentProfile[]>((_, reject) => {
			rejectFirst = reject;
		});
		const list = vi
			.fn<() => Promise<readonly AgentProfile[]>>()
			.mockImplementationOnce(() => first)
			.mockImplementationOnce(async () => profiles);
		installApi(list);
		const user = userEvent.setup();

		render(<FieldsHarness initial={draftWith({ agentProfileId: researcher.id })} />);
		expect(screen.getByText("正在加载智能体…")).toBeTruthy();

		await act(async () => {
			rejectFirst(new Error("ipc failed"));
		});
		expect(await screen.findByText("智能体加载失败")).toBeTruthy();
		expect(screen.queryByRole("combobox", { name: "智能体" })).toBeNull();

		await user.click(screen.getByRole("button", { name: "重试" }));
		const select = await screen.findByRole("combobox", { name: "智能体" });
		expect(select).toHaveProperty("value", researcher.id);
		expect(screen.queryByText("智能体加载失败")).toBeNull();
	});

	it("hides the agent row for a bound same-session task, shows it otherwise, and maps selection to the draft", async () => {
		const profiles = agentProfileFixture();
		const developer = profiles.find((agent) => agent.name === "Developer");
		if (!developer) throw new Error("missing Developer fixture");
		installApi(async () => profiles);
		const user = userEvent.setup();

		const bound = render(
			<FieldsHarness
				initial={draftWith({ runMode: "same-session", sessionPath: "C:/sessions/bound.jsonl" })}
			/>,
		);
		expect(screen.queryByRole("combobox", { name: "智能体" })).toBeNull();
		expect(screen.queryByText("每次新建的会话以该智能体的身份运行，使用它的人格与能力。")).toBeNull();
		bound.unmount();

		render(<FieldsHarness initial={draftWith({ runMode: "same-session", sessionPath: null })} />);
		const select = await screen.findByRole("combobox", { name: "智能体" });
		expect(select).toHaveProperty("value", "");
		await user.selectOptions(select, developer.id);
		expect(select).toHaveProperty("value", developer.id);
		await user.selectOptions(select, "");
		expect(select).toHaveProperty("value", "");
	});

	it("shows loading feedback before the agent list is ready even when no agent is selected", async () => {
		let resolveList!: (profiles: readonly AgentProfile[]) => void;
		const pending = new Promise<readonly AgentProfile[]>((resolve) => {
			resolveList = resolve;
		});
		installApi(() => pending);

		render(<FieldsHarness initial={draftWith()} />);
		expect(screen.getByText("正在加载智能体…")).toBeTruthy();

		await act(async () => {
			resolveList(agentProfileFixture());
		});
		const select = await screen.findByRole("combobox", { name: "智能体" });
		expect(select).toHaveProperty("value", "");
	});

	it("edits the precheck command and timeout", async () => {
		installApi(async () => agentProfileFixture());
		const user = userEvent.setup();

		render(<FieldsHarness initial={draftWith()} showAgent={false} />);
		expect(
			screen.getByText(
				"到点后先在项目目录以你的身份和权限运行，无需另行确认；退出码 0 才继续执行，其他退出码跳过本次，不创建会话也不调用模型。",
			),
		).toBeTruthy();

		const command = screen.getByRole("textbox", { name: "前置检查" });
		await user.type(command, "git diff --quiet");
		expect(command).toHaveProperty("value", "git diff --quiet");

		const timeout = screen.getByRole("spinbutton", { name: "超时（秒）" });
		await user.type(timeout, "45");
		expect(timeout).toHaveProperty("value", "45");

		await user.clear(timeout);
		expect(timeout).toHaveProperty("value", "");
	});

	it("does not request the agent directory when the agent row is hidden", async () => {
		let loaded = false;
		const list = vi.fn(async () => {
			loaded = true;
			return agentProfileFixture();
		});
		installApi(list);

		render(<FieldsHarness initial={draftWith()} showAgent={false} />);
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(loaded).toBe(false);
		expect(screen.queryByRole("combobox", { name: "智能体" })).toBeNull();
	});
});
