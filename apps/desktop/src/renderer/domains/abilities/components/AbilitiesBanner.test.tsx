// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { AbilityBannerIcon } from "../types";
import { AbilitiesBanner } from "./AbilitiesBanner";

const navigate = vi.fn();
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));

const icons: AbilityBannerIcon[] = ["a", "b", "c"].map((id) => ({
	id,
	type: "skill",
	title: `Title ${id}`,
	description: `About ${id}`,
}));

beforeEach(() => navigate.mockClear());

it("introduces the ability that was picked and opens its details", async () => {
	const user = userEvent.setup();
	render(<AbilitiesBanner icons={icons} />);
	const entry = screen.getAllByRole("button", { name: /^Title/, current: false })[0]!;
	const id = entry.textContent!.replace("Title ", "");

	await user.click(entry);
	expect(entry.getAttribute("aria-current")).toBe("true");
	expect(screen.getAllByText(/^About/).map((node) => node.textContent)).toEqual([`About ${id}`]);

	await user.click(screen.getByRole("button", { name: "banner.details" }));
	expect(navigate).toHaveBeenCalledWith({ to: "/abilities", search: { detail: id } });
});

it("falls back to another ability when the selected one leaves the catalog", async () => {
	const { rerender } = render(<AbilitiesBanner icons={icons} />);
	const entry = screen.getAllByRole("button", { name: /^Title/, current: false })[0]!;
	const id = entry.textContent!.replace("Title ", "");
	await userEvent.setup().click(entry);

	rerender(<AbilitiesBanner icons={icons.filter((icon) => icon.id !== id)} />);
	expect(screen.queryByText(`About ${id}`)).toBeNull();
	expect(screen.getAllByText(/^About/)).toHaveLength(1);
});

it("introduces the market while nothing has loaded", () => {
	render(<AbilitiesBanner icons={[]} />);
	expect(screen.getByText("banner.title")).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();
});
