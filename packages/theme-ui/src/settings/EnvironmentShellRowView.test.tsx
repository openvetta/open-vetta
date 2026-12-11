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
	{ path: "C:\\Program Files\\PowerShell\\7\\pwsh.exe", name: "PowerShell", kind: "powershell", version: "7.4.0" },
	{ path: "C:\\softwares\\git\\Git\\bin\\bash.exe", name: "Git Bash", kind: "posix" },
	{ path: "C:\\Windows\\System32\\cmd.exe", name: "Command Prompt", kind: "cmd" },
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

describe("命令 Shell 行", () => {
	it("当前是自动选择时，下拉里就能看到全部候选——不必先点开对话框", () => {
		const { container } = render();
		const select = container.querySelector("select");
		const options = Array.from(select?.querySelectorAll("option") ?? []).map((option) => option.textContent);

		expect(select?.value).toBe("__auto__");
		expect(options).toEqual(["Automatic", "PowerShell · 7.4.0", "Git Bash", "Command Prompt"]);
	});

	it("在下拉里选一个壳直接生效，不需要经过对话框", () => {
		const { container, events } = render();
		const select = container.querySelector("select") as HTMLSelectElement;

		act(() => {
			select.value = CANDIDATES[1]!.path;
			select.dispatchEvent(new Event("change", { bubbles: true }));
		});

		expect(events).toEqual([`select:${CANDIDATES[1]!.path}`]);
	});

	it("选回「自动选择」传 null，表示清掉 shellPath", () => {
		const { container, events } = render({ current: CANDIDATES[0]! });
		const select = container.querySelector("select") as HTMLSelectElement;

		act(() => {
			select.value = "__auto__";
			select.dispatchEvent(new Event("change", { bubbles: true }));
		});

		expect(events).toEqual(["select:auto"]);
	});

	it("自定义路径不在候选里时仍作为当前值出现在下拉中", () => {
		const custom = { path: "D:\\tools\\nu.exe", name: "D:\\tools\\nu.exe", kind: "unknown" as const };
		const { container } = render({ current: custom });
		const select = container.querySelector("select") as HTMLSelectElement;

		expect(select.value).toBe(custom.path);
		expect(Array.from(select.options).some((option) => option.value === custom.path)).toBe(true);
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



