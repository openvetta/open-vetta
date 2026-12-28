// @vitest-environment jsdom
import { type AutomationDraft, emptyAutomationDraft } from "@domains/scheduler/automation-draft";
import { cleanup, render, screen } from "@testing-library/react";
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
	settingRowDividerClass: "",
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

function installApi(): void {
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			webhook: { list: vi.fn(async () => []) },
			session: { listSessions: vi.fn(async () => []) },
		},
	});
}

function FieldsHarness({ initial }: { initial: AutomationDraft }): JSX.Element {
	const [draft, setDraft] = useState(initial);
	return (
		<I18nextProvider i18n={i18n}>
			<SchedulerTaskFields value={draft} onChange={setDraft} />
		</I18nextProvider>
	);
}

afterEach(() => {
	cleanup();
});

describe("scheduler task fields", () => {
	it("edits the precheck command and timeout", async () => {
		installApi();
		const user = userEvent.setup();

		render(<FieldsHarness initial={draftWith()} />);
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

	it("offers project and run-mode choices but no agent choice", async () => {
		installApi();

		render(<FieldsHarness initial={draftWith({ runMode: "same-session", sessionPath: null })} />);

		expect(await screen.findByRole("combobox", { name: "项目" })).toBeTruthy();
		expect(screen.getByRole("combobox", { name: "会话" })).toBeTruthy();
		expect(screen.queryByRole("combobox", { name: "智能体" })).toBeNull();
	});
});
