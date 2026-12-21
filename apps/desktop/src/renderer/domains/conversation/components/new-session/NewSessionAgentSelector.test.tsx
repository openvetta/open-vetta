// @vitest-environment jsdom

import type { AgentProfile } from "@/shared/agent-profiles";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewSessionAgentSelector } from "./NewSessionAgentSelector";
import { agentTargetKey, type NewSessionTargetKey } from "./target";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

function profile(id: string, name: string): AgentProfile {
	return {
		id,
		revision: 1,
		name,
		description: `${name} description`,
		mentionHandle: id,
		blueprintId: `plugin:preset-agent:${id}`,
		abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		createdAt: 0,
		updatedAt: 0,
	};
}

describe("NewSessionAgentSelector", () => {
	const library = ["Master", "Researcher", "Executor", "Auditor", "Architect"].map((name) =>
		profile(name.toLowerCase(), name),
	);
	const agent = library[1]!;

	function mockCatalog(next: readonly AgentProfile[] = library): void {
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: { agentProfiles: { list: vi.fn(async () => next) } },
		});
	}

	beforeEach(() => {
		mockCatalog();
		// 浮层里的列表靠 ResizeObserver 判断要不要渐隐，jsdom 没有它。
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe(): void {}
				unobserve(): void {}
				disconnect(): void {}
			},
		);
	});

	function Harness({ onSelect }: { onSelect: (key: NewSessionTargetKey | null) => void }): JSX.Element {
		const [selectedKey, setSelectedKey] = useState<NewSessionTargetKey | null>(null);
		return (
			<NewSessionAgentSelector
				selectedKey={selectedKey}
				onSelect={(targetKey) => {
					setSelectedKey(targetKey);
					onSelect(targetKey);
				}}
			/>
		);
	}

	it("picks an agent from the library and shows only that agent's avatar on the trigger", async () => {
		const onSelect = vi.fn();
		const user = userEvent.setup();
		render(<Harness onSelect={onSelect} />);

		const trigger = screen.getByRole("button", { name: "newSession.agentSelector.pickTitle" });
		expect(within(trigger).getByText("newSession.agentSelector.pick")).toBeDefined();
		await user.click(trigger);

		await user.click(await screen.findByRole("option", { name: new RegExp(agent.name) }));
		expect(onSelect).toHaveBeenCalledWith(agentTargetKey(agent.id));

		const selectedTrigger = screen.getByRole("button", { name: "newSession.agentSelector.switchTitle" });
		expect(within(selectedTrigger).getByText(agent.name)).toBeDefined();
		expect(selectedTrigger.querySelectorAll("img")).toHaveLength(1);
	});

	it("lists agents in one group with no team group", async () => {
		const user = userEvent.setup();
		render(<Harness onSelect={vi.fn()} />);

		await user.click(screen.getByRole("button", { name: "newSession.agentSelector.pickTitle" }));

		const group = await screen.findByRole("listbox", { name: "newSession.agentSelector.groupAgents" });
		expect(within(group).getAllByRole("option")).toHaveLength(library.length);
		expect(screen.queryByRole("listbox", { name: "newSession.agentSelector.groupTeams" })).toBeNull();
	});

	it("marks the current pick when the stage reopens and offers to clear it", async () => {
		const onSelect = vi.fn();
		const user = userEvent.setup();
		render(<Harness onSelect={onSelect} />);

		await user.click(screen.getByRole("button", { name: "newSession.agentSelector.pickTitle" }));
		expect(screen.queryByRole("button", { name: "newSession.agentSelector.clear" })).toBeNull();
		await user.click(await screen.findByRole("option", { name: new RegExp(agent.name) }));

		await user.click(screen.getByRole("button", { name: "newSession.agentSelector.switchTitle" }));
		const picked = await screen.findByRole("option", { name: new RegExp(agent.name) });
		expect(picked.getAttribute("aria-selected")).toBe("true");
		expect(screen.getByRole("option", { name: /Auditor/ }).getAttribute("aria-selected")).toBe("false");

		await user.click(screen.getByRole("button", { name: "newSession.agentSelector.clear" }));
		expect(onSelect).toHaveBeenLastCalledWith(null);
		expect(screen.getByRole("button", { name: "newSession.agentSelector.pickTitle" })).toBeDefined();
	});

	it("filters the library once it is long enough to need a search box", async () => {
		const user = userEvent.setup();
		// 搜索框只在条目多到一定数量时出现，再添一个越过阈值。
		mockCatalog([...library, profile("translator", "Translate")]);
		render(<Harness onSelect={vi.fn()} />);

		await user.click(screen.getByRole("button", { name: "newSession.agentSelector.pickTitle" }));
		await screen.findByRole("option", { name: new RegExp(agent.name) });
		await user.type(screen.getByPlaceholderText("newSession.agentSelector.searchPlaceholder"), "Translate");

		expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
			expect.stringContaining("Translate"),
		]);
	});
});
