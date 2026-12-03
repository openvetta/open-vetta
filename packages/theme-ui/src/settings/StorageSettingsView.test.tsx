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
			cleanEmpty: "Clear",
			inUse: "In use",
			nothingToClean: "Nothing to clear",
			cleanableHint: (size) => `${size} can be cleared`,
			afterClean: (size) => `${size} after clearing`,
			selectHint: "Select items",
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
		overview: {
			totalBytes: 4096,
			capacityBytes: 4096,
			shares: [
				{ kind: "required", label: "Needed", bytes: 1024, items: [{ id: "runtimes", label: "Runtimes", bytes: 1024 }] },
				{ kind: "yours", label: "Yours", bytes: 2048, items: [{ id: "projects", label: "Projects", bytes: 2048 }] },
				{ kind: "cleanable", label: "Clearable", bytes: 1024, items: [{ id: "downloads", label: "Download cache", bytes: 1024 }] },
			],
		},
		assistPotential: null,
		cleanActions: [
			{ id: "downloads", title: "Download cache", description: "npm", bytes: 1024, blocked: false, selected: true },
			{ id: "interface", title: "Interface cache", description: "ui", bytes: 0, blocked: true, selected: true },
		],
		largest: [],
		scanning: false,
		cleaning: false,
		cleanResult: null,
		error: null,
		onRescan: () => {},
		onToggleClean: () => {},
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

const button = (container: HTMLElement, label: string) =>
	[...container.querySelectorAll("button")].find((item) => item.textContent === label);

describe("StorageSettingsView", () => {
	it("预告清理后的占用；使用中的条目不能勾选", () => {
		const container = render();
		expect(container.textContent).toContain("3.00 KB after clearing");
		expect(container.textContent).toContain("In use");
		expect([...container.querySelectorAll("input")].map((box) => [box.checked, box.disabled])).toEqual([
			[true, false],
			[false, true],
		]);
		expect(button(container, "Clear 1.00 KB")?.disabled).toBe(false);
	});

	it("聚焦图例时读出该类的大小、占比与构成，移开后恢复总占用", () => {
		const container = render();
		const legend = button(container, "Needed1.00 KB");
		act(() => legend?.focus());
		expect(container.textContent).toContain("25%");
		expect(container.textContent).toContain("Runtimes 1.00 KB");
		act(() => legend?.blur());
		expect(container.textContent).not.toContain("25%");
		expect(container.textContent).toContain("1.00 KB can be cleared");
	});

	it("清理中或重新计算中不能再发起清理", () => {
		expect(button(render({ cleaning: true }), "Clearing")?.disabled).toBe(true);
		expect(button(render({ scanning: true }), "Clear 1.00 KB")?.disabled).toBe(true);
	});

	it("没有可清理内容时只留一句说明，不显示清理按钮", () => {
		const container = render({ cleanActions: [] });
		expect(container.textContent).toContain("Nothing to clear");
		expect(button(container, "Clear")).toBeUndefined();
	});

	it("没有会话记录的项目点击后显示位置，不能打开或删除", () => {
		const revealed: string[] = [];
		const container = render({
			largest: [
				{ id: "p", kind: "projects", title: "Site", meta: "Project", bytes: 1024, onReveal: () => revealed.push("p") },
			],
		});
		const labels = [...container.querySelectorAll("li [aria-label]")].map((item) => item.getAttribute("aria-label"));
		expect(labels).toEqual(["Show location Site"]);
		act(() => container.querySelector<HTMLElement>('[aria-label="Show location Site"]')?.click());
		expect(revealed).toEqual(["p"]);
	});
});
