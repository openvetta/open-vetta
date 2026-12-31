// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { AbilityBannerIcon } from "../types";
import { AbilitiesBanner } from "./AbilitiesBanner";

let location: unknown = null;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => (target: unknown) => {
		location = target;
	},
}));

const icons: AbilityBannerIcon[] = ["a", "b", "c"].map((id) => ({
	id,
	type: "skill",
	icon: "solar:code-bold",
	title: `Title ${id}`,
	description: "",
}));

it("opens the details of the ability whose icon is clicked", async () => {
	render(<AbilitiesBanner icons={icons} />);
	expect(screen.getAllByRole("button")).toHaveLength(3);
	await userEvent.setup().click(screen.getByRole("button", { name: "Title b" }));
	expect(location).toEqual({ to: "/abilities", search: { detail: "b" } });
});

it("still introduces the market while nothing has loaded", () => {
	render(<AbilitiesBanner icons={[]} />);
	expect(screen.getByText("banner.title")).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();
});
