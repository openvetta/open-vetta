// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AbilitiesModel, AbilityItem, SkillAbility } from "../types";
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
	it("lists author, downloads and installed state on public abilities, leaving out what is unknown", () => {
		const view = render(<AbilityCard item={ability({ fromMarket: true })} model={model} />);
		expect(screen.queryByText("detail.meta.author")).toBeNull();
		expect(screen.queryByText("card.downloads")).toBeNull();
		expect(screen.queryByText("status.installed")).toBeNull();

		view.rerender(
			<AbilityCard item={ability({ fromMarket: true, author: "Vetta", downloadCount: 103 })} model={model} />,
		);
		expect(screen.getByText("Vetta")).toBeTruthy();
		expect(screen.getByText("103")).toBeTruthy();
		expect(screen.queryByText("status.installed")).toBeNull();

		view.rerender(<AbilityCard item={ability({ fromMarket: true, installed: true, enabled: true })} model={model} />);
		expect(screen.getByText("status.installed")).toBeTruthy();
	});

	it("does not repeat the installed state on builtin or personal abilities", () => {
		const view = render(
			<AbilityCard item={ability({ isBuiltin: true, installed: true, author: "Vetta" })} model={model} />,
		);
		expect(screen.getByText("Vetta")).toBeTruthy();
		expect(screen.queryByText("status.installed")).toBeNull();

		view.rerender(<AbilityCard item={ability({ isCustom: true, installed: true, author: "Me" })} model={model} />);
		expect(screen.queryByText("Me")).toBeNull();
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
