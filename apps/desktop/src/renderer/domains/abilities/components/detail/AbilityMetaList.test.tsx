// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AbilitiesModel, AbilityItem } from "../../types";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("../../hooks/useAbilityText", () => ({ useAbilityText: () => vi.fn() }));

import { AbilityMetaList } from "./AbilityMetaList";

const item = {
	catalogSource: { kind: "github", name: "Community", repository: "https://github.com/acme/plugins" },
} as unknown as AbilityItem;
const model = { findById: () => null } as unknown as AbilitiesModel;

describe("AbilityMetaList", () => {
	it("shows links without the protocol while keeping the full address, and ends with the source", () => {
		render(
			<AbilityMetaList
				meta={[
					{ key: "homepage", value: "https://acme.dev/" },
					{ key: "license", value: "MIT" },
					{ label: "Empty", value: "  " },
				]}
				item={item}
				model={model}
			/>,
		);

		expect(screen.getAllByRole("term").map((node) => node.textContent)).toEqual([
			"meta.homepage",
			"meta.license",
			"detail.source.title",
		]);
		const homepage = screen.getByRole("link", { name: "acme.dev" });
		expect(homepage.getAttribute("href")).toBe("https://acme.dev/");
		expect(homepage.getAttribute("title")).toBe("https://acme.dev/");
		expect(screen.getByText("MIT").closest("a")).toBeNull();
		expect(screen.getByText("Community")).toBeTruthy();
		expect(screen.getByRole("link", { name: "github.com/acme/plugins" })).toBeTruthy();
	});
});
