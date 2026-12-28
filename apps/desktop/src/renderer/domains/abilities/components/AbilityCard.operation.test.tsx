// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AbilitiesModel, AbilityItem, PluginAbility, SkillAbility } from "../types";
import { AbilityCard } from "./AbilityCard";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("../hooks/useAbilityText", () => ({
	useAbilityText: () => (item: AbilityItem) => ({ title: item.title, description: item.description }),
}));
vi.mock("./AbilityIcon", () => ({ AbilityIcon: () => <span aria-hidden="true" /> }));
vi.mock("./AbilityBadges", () => ({ AbilityStatusBadges: () => null }));
vi.mock("./detail/loadAbilityDetailView", () => ({ loadAbilityDetailView: async () => ({}) }));

const model = {
	install: vi.fn(),
	uninstall: vi.fn(),
	toggle: vi.fn(),
	reloadPlugin: vi.fn(),
} as unknown as AbilitiesModel;

function ability(overrides: Partial<SkillAbility> = {}): SkillAbility {
	return {
		id: "skill:demo",
		slug: "demo",
		type: "skill",
		catalogSource: { kind: "local", id: "local" },
		title: "Demo ability",
		description: "Helps with a familiar task",
		category: "General",
		tags: [],
		author: "",
		license: "MIT",
		version: "1.0.0",
		installed: false,
		enabled: false,
		readonly: false,
		needsUpdate: false,
		setupRequired: false,
		busy: false,
		downloadCount: 0,
		isCustom: false,
		isBuiltin: false,
		fromMarket: false,
		searchTerms: ["demo"],
		...overrides,
	};
}

afterEach(cleanup);

describe("AbilityCard operation feedback", () => {
	it("marks only user-installed public abilities as installed", () => {
		const view = render(<AbilityCard item={ability({ fromMarket: true })} model={model} />);
		expect(screen.queryByText("status.installed")).toBeNull();

		view.rerender(<AbilityCard item={ability({ fromMarket: true, installed: true, enabled: true })} model={model} />);
		expect(screen.getByText("status.installed")).toBeTruthy();

		view.rerender(<AbilityCard item={ability({ isBuiltin: true, installed: true, enabled: true })} model={model} />);
		expect(screen.queryByText("status.installed")).toBeNull();

		view.rerender(<AbilityCard item={ability({ isCustom: true, installed: true, enabled: true })} model={model} />);
		expect(screen.queryByText("status.installed")).toBeNull();
	});

	it("replaces the description with installation progress without putting text inside the add button", () => {
		const view = render(<AbilityCard item={ability()} model={model} />);
		expect(screen.getByText("Helps with a familiar task")).toBeTruthy();
		expect(screen.getByRole("button", { name: "actions.add" })).toBeTruthy();

		view.rerender(
			<AbilityCard item={ability({ busy: true, operation: "installing" })} model={model} />,
		);

		const status = screen.getByRole("status");
		expect(status.textContent).toBe("operation.installing");
		expect(status.closest("button")).toBeNull();
		expect(screen.queryByText("Helps with a familiar task")).toBeNull();
		expect(screen.queryByRole("button", { name: "actions.add" })).toBeNull();

		view.rerender(<AbilityCard item={ability({ installed: true, enabled: true })} model={model} />);
		expect(screen.getByText("Helps with a familiar task")).toBeTruthy();
		expect(screen.getByRole("button", { name: "actions.more" })).toBeTruthy();
	});

	it("uses the same description-line feedback while removing an installed ability", () => {
		const view = render(
			<AbilityCard item={ability({ installed: true, enabled: true })} model={model} />,
		);
		expect(screen.getByText("Helps with a familiar task")).toBeTruthy();
		expect(screen.getByRole("button", { name: "actions.more" })).toBeTruthy();

		view.rerender(
			<AbilityCard
				item={ability({ installed: true, enabled: true, busy: true, operation: "removing" })}
				model={model}
			/>,
		);

		const status = screen.getByRole("status");
		expect(status.textContent).toBe("operation.removing");
		expect(status.closest("button")).toBeNull();
		expect(screen.queryByText("Helps with a familiar task")).toBeNull();
		expect(screen.queryByRole("button", { name: "actions.more" })).toBeNull();

		view.rerender(<AbilityCard item={ability()} model={model} />);
		expect(screen.getByText("Helps with a familiar task")).toBeTruthy();
		expect(screen.getByRole("button", { name: "actions.add" })).toBeTruthy();
	});
});

describe("AbilityCard swarm skill entry", () => {
	function openMore(item: SkillAbility, converted: string[] = []): void {
		const withSwarm = { ...model, makeSwarmSkill: (target: AbilityItem) => converted.push(target.slug) } as AbilitiesModel;
		render(<AbilityCard item={item} model={withSwarm} />);
		fireEvent.keyDown(screen.getByRole("button", { name: "actions.more" }), { key: "Enter" });
	}

	it("offers to make the user's own regular skill a swarm skill", () => {
		const converted: string[] = [];
		openMore(ability({ isCustom: true, installed: true, enabled: true }), converted);

		fireEvent.click(screen.getByRole("menuitem", { name: "actions.makeSwarmSkill" }));

		expect(converted).toEqual(["demo"]);
	});

	it("does not offer it for marketplace skills or skills that already are swarm skills", () => {
		openMore(ability({ fromMarket: true, installed: true, enabled: true }));
		expect(screen.queryByRole("menuitem", { name: "actions.makeSwarmSkill" })).toBeNull();
		cleanup();

		openMore(ability({ isCustom: true, installed: true, enabled: true, swarm: { color: 3 } }));
		expect(screen.queryByRole("menuitem", { name: "actions.makeSwarmSkill" })).toBeNull();
	});
});

describe("AbilityCard context menu", () => {
	function plugin(source: "archive" | "npm" | "system", overrides: Partial<PluginAbility> = {}): PluginAbility {
		return {
			...ability({ installed: true, enabled: true }),
			id: "plugin:demo",
			type: "plugin",
			plugin: { id: "demo", source },
			permissions: [],
			grantedPermissions: [],
			commands: [],
			grantedCommands: [],
			...overrides,
		} as unknown as PluginAbility;
	}

	it("shares a personal plugin from the right-click menu without opening its details", () => {
		const shared: string[] = [];
		const sharePlugin = async (target: PluginAbility, name: string): Promise<void> => {
			shared.push(`${target.id} ${name}`);
		};
		const item = plugin("archive");
		render(<AbilityCard item={item} model={{ ...model, sharePlugin } as unknown as AbilitiesModel} />);

		fireEvent.contextMenu(screen.getByText("Demo ability"), { clientX: 40, clientY: 60 });
		fireEvent.click(screen.getByRole("menuitem", { name: "actions.share" }));

		expect(shared).toEqual(["plugin:demo Demo ability"]);
		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("offers the other actions but not sharing for built-in plugins and skills", () => {
		for (const item of [
			plugin("system", { isBuiltin: true }),
			ability({ isCustom: true, installed: true, enabled: true }),
		]) {
			render(<AbilityCard item={item} model={model} />);
			fireEvent.contextMenu(screen.getByText("Demo ability"));
			expect(screen.getByRole("menuitem", { name: "actions.viewDetails" })).toBeTruthy();
			expect(screen.queryByRole("menuitem", { name: "actions.share" })).toBeNull();
			cleanup();
		}
	});

	it("has no menu for abilities that are not installed", () => {
		render(<AbilityCard item={ability()} model={model} />);
		fireEvent.contextMenu(screen.getByText("Demo ability"));
		expect(screen.queryByRole("menu")).toBeNull();
	});
});
