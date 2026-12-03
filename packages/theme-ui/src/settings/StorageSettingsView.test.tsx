// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { StorageSettingsView, type StorageSettingsViewProps } from "./StorageSettingsView";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mounted: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
	for (const { root, container } of mounted.splice(0)) {
		act(() => root.unmount());
		container.remove();
	}
});

function render(overrides: Partial<StorageSettingsViewProps> = {}): HTMLDivElement {
	const props: StorageSettingsViewProps = {
		labels: {
			title: "Storage",
			description: "What Vetta keeps",
			total: "Total",
			scanning: "Calculating",
			rescan: "Recalculate",
			cleaning: "Clearing",
			clean: (size) => `Clear ${size}`,
			nothingToClean: "Nothing to clear",
			assistTitle: "Clean up with Vetta",
			assistDescription: "Vetta lists items",
			assistAction: "Start chat",
			open: "Open",
			reveal: "Show location",
			delete: "Delete",
			sections: { overview: "Overview", clean: "Clean up", largest: "Largest" },
			largestDescription: "Your content",
		},
		overviewSection: { id: "storage-overview" },
		cleanSection: { id: "storage-clean" },
		largestSection: { id: "storage-largest" },
		overview: null,
		cleanActions: [
			{ id: "downloads", title: "Download cache", description: "npm", bytes: 1024 },
			{ id: "interface", title: "Interface cache", description: "ui", bytes: 0 },
		],
		largest: [],
		scanning: false,
		cleaningId: null,
		notice: null,
		onRescan: () => {},
		onClean: () => {},
		onAssist: () => {},
		...overrides,
	};
	const container = document.createElement("div");
	document.body.append(container);
	const root = createRoot(container);
	mounted.push({ root, container });
	act(() => root.render(<StorageSettingsView {...props} />));
	return container;
}

const buttons = (container: HTMLElement) =>
	[...container.querySelectorAll("button")].map((button) => [button.textContent, button.disabled]);

describe("StorageSettingsView", () => {
	it("没有可清理内容时按钮不可用，让 Vetta 清理始终可点", () => {
		expect(buttons(render())).toEqual([
			["Recalculate", false],
			["Clear 1.00 KB", false],
			["Nothing to clear", true],
			["Start chat", false],
		]);
	});

	it("清理进行中不能再发起清理或重新计算", () => {
		expect(buttons(render({ cleaningId: "downloads" }))).toEqual([
			["Recalculate", true],
			["Clearing", true],
			["Nothing to clear", true],
			["Start chat", false],
		]);
	});

	it("没有会话记录的项目只能显示位置，不能打开或删除", () => {
		const row = { id: "p", title: "Site", meta: "Project", bytes: 1024, onReveal: () => {} };
		const labels = buttons(render({ largest: [row] })).map(([label]) => label);
		expect(labels).toContain("Show location");
		expect(labels).not.toContain("Open");
		expect(document.querySelector('[aria-label="Delete Site"]')).toBeNull();
	});
});
