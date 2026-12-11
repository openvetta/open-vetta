// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
	type EnvironmentShellCandidateView,
	EnvironmentShellRowView,
	type EnvironmentShellRowViewProps,
} from "./EnvironmentShellRowView";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mounted: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
	for (const { root, container } of mounted.splice(0)) {
		act(() => root.unmount());
		container.remove();
	}
});

const CANDIDATES: EnvironmentShellCandidateView[] = [
	{
		path: "C:\\softwares\\powershell\\7\\pwsh.exe",
		name: "PowerShell",
		qualifier: "PowerShell 7",
		kind: "powershell",
		version: "7.4.0",
	},
	{ path: "C:\\softwares\\git\\Git\\bin\\bash.exe", name: "Git Bash", kind: "posix" },
	{ path: "C:\\Windows\\System32\\cmd.exe", name: "cmd", kind: "cmd" },
];

const labels: EnvironmentShellRowViewProps["labels"] = {
	title: "Command shell",
	description: "Used by commands and the terminal",
	auto: "Automatic",
	autoHint: "PowerShell 7 first",
	change: "Change",
	chooseTitle: "Choose",
	chooseDescription: "Pick one",
	cancel: "Cancel",
	empty: "None",
	customPath: "Custom path",
	customPathPlaceholder: "C:\\bash.exe",
	customPathHint: "Must exist",
	save: "Use",
	posixHint: "POSIX shell",
	refresh: "Detect again",
	autoValue: "__auto__",
	customValue: "__custom__",
};

function render(overrides: Partial<EnvironmentShellRowViewProps> = {}): {
	container: HTMLDivElement;
	/** 用户操作产生的可观察结果：选中了哪个壳，或打开了自定义路径对话框。 */
	events: string[];
} {
	const events: string[] = [];
	const onSelect = (path: string | null): void => {
		events.push(`select:${path ?? "auto"}`);
	};
	const onChange = (): void => {
		events.push("change");
	};
	const props: EnvironmentShellRowViewProps = {
		candidates: CANDIDATES,
		current: null,
		loading: false,
		labels,
		onChange,
		onSelect,
		...overrides,
	};
	const container = document.createElement("div");
	const root = createRoot(container);
	act(() => root.render(<EnvironmentShellRowView {...props} />));
	mounted.push({ root, container });
	document.body.append(container);
	return { container, events };
}

/** 触发器按钮上的文字。 */
function triggerLabel(container: HTMLElement): string {
	return container.querySelector(`button[aria-label="${labels.title}"]`)?.textContent?.trim() ?? "";
}

/** 展开下拉（Popover 走 portal，要查 document.body），返回全部选项文案。 */
function openOptions(container: HTMLElement): string[] {
	const trigger = container.querySelector(`button[aria-label="${labels.title}"]`);
	act(() => (trigger as HTMLButtonElement).click());
	const panel = document.body.querySelector('[role="dialog"], [data-radix-popper-content-wrapper]');
	const items = Array.from(panel?.querySelectorAll("button") ?? []).filter(
		(button) => button !== trigger && button.textContent !== labels.change,
	);
	return items.map((button) => button.textContent?.replace(/\s+/g, " ").trim() ?? "");
}

/** 在下拉里点某个选项。 */
function pickOption(container: HTMLElement, label: string): void {
	const trigger = container.querySelector(`button[aria-label="${labels.title}"]`);
	act(() => (trigger as HTMLButtonElement).click());
	const item = Array.from(document.body.querySelectorAll("button")).find(
		(button) => button !== trigger && (button.textContent?.replace(/\s+/g, " ").trim() ?? "") === label,
	);
	act(() => item?.click());
}

describe("命令 Shell 行", () => {
	it("当前是自动选择时，下拉里就能看到全部候选——不必先点开对话框", () => {
		const { container } = render();

		expect(triggerLabel(container)).toBe("Automatic");
		expect(openOptions(container)).toEqual(["Automatic", "PowerShell 7", "Git Bash", "cmd"]);
	});

	it("同种壳带区分名：两个 PowerShell 不会都显示成「PowerShell」", () => {
		const windowsPowerShell = {
			path: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
			name: "PowerShell",
			qualifier: "Windows PowerShell 5.1",
			kind: "powershell" as const,
			version: "5.1.26100.1882",
		};
		const { container } = render({ candidates: [CANDIDATES[0]!, windowsPowerShell] });
		const options = openOptions(container);

		expect(options).toEqual(["Automatic", "PowerShell 7", "Windows PowerShell 5.1"]);
		expect(new Set(options).size).toBe(options.length);
	});

	it("下拉项只放名字：版本号与路径改在行下方显示，面板才不会被长文本撑破", () => {
		const { container } = render();
		const options = openOptions(container);

		expect(options.some((option) => option.includes("7.4.0"))).toBe(false);
		expect(options.some((option) => option.includes("\\"))).toBe(false);
	});

	it("在下拉里选一个壳直接生效，不需要经过对话框", () => {
		const { container, events } = render();

		pickOption(container, "Git Bash");

		expect(events).toEqual([`select:${CANDIDATES[1]!.path}`]);
	});

	it("选带区分名的壳时按名字点，落到对应路径", () => {
		const { container, events } = render();

		pickOption(container, "PowerShell 7");

		expect(events).toEqual([`select:${CANDIDATES[0]!.path}`]);
	});

	it("选回「自动选择」传 null，表示清掉 shellPath", () => {
		const { container, events } = render({ current: CANDIDATES[0]! });

		pickOption(container, "Automatic");

		expect(events).toEqual(["select:auto"]);
	});

	it("自定义路径不在候选里时仍作为当前值出现在下拉中", () => {
		const custom = { path: "D:\\tools\\nu.exe", name: "D:\\tools\\nu.exe", kind: "unknown" as const };
		const { container } = render({ current: custom });

		expect(triggerLabel(container)).toBe(custom.path);
		expect(openOptions(container)).toContain(custom.path);
	});

	it("选中某个壳后，版本号与完整路径显示在行下方", () => {
		const { container } = render({ current: CANDIDATES[0]! });

		expect(container.textContent).toContain("7.4.0");
		expect(container.textContent).toContain(CANDIDATES[0]!.path);
	});

	it("POSIX 壳显示语法提示，PowerShell 不显示", () => {
		const posix = render({ current: CANDIDATES[1]! });
		expect(posix.container.textContent).toContain("POSIX shell");
		for (const { root, container } of mounted.splice(0)) {
			act(() => root.unmount());
			container.remove();
		}

		const powershell = render({ current: CANDIDATES[0]! });
		expect(powershell.container.textContent).not.toContain("POSIX shell");
	});

	it("「更改」按钮仍然打开对话框，用于填自定义路径", () => {
		const { container, events } = render();
		const button = Array.from(container.querySelectorAll("button")).find(
			(element) => element.textContent === labels.change,
		);

		act(() => button?.click());

		expect(events).toEqual(["change"]);
	});
});



