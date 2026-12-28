// @vitest-environment jsdom
import { createStore } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import {
	DEFAULT_SIDEBAR_SECTION_LAYOUT,
	moveSection,
	parseSidebarSectionLayout,
	setSectionVisible,
	sidebarSectionLayoutAtom,
} from "./sidebar-sections";

const STORAGE_KEY = "vetta-sidebar-section-layout";

afterEach(() => localStorage.removeItem(STORAGE_KEY));

describe("sidebar section layout", () => {
	it("shows projects, chats and archived by default, and hides Claw", () => {
		expect(createStore().get(sidebarSectionLayoutAtom)).toEqual({
			order: ["projects", "conversations", "claw", "archived"],
			hidden: ["claw"],
		});
	});

	it("persists changes and keeps a hidden section's place", () => {
		const store = createStore();
		const moved = moveSection(DEFAULT_SIDEBAR_SECTION_LAYOUT, "claw", "projects");
		store.set(sidebarSectionLayoutAtom, setSectionVisible(moved, "claw", true));
		store.set(sidebarSectionLayoutAtom, setSectionVisible(store.get(sidebarSectionLayoutAtom), "projects", false));

		expect(parseSidebarSectionLayout(JSON.parse(localStorage.getItem(STORAGE_KEY) as string))).toEqual({
			order: ["claw", "projects", "conversations", "archived"],
			hidden: ["projects"],
		});
	});

	it("moves a section before another one or to the end", () => {
		const orderAfter = (...args: [Parameters<typeof moveSection>[1], Parameters<typeof moveSection>[2]]) =>
			moveSection(DEFAULT_SIDEBAR_SECTION_LAYOUT, ...args).order;
		expect(orderAfter("archived", "conversations")).toEqual(["projects", "archived", "conversations", "claw"]);
		expect(orderAfter("projects", null)).toEqual(["conversations", "claw", "archived", "projects"]);
		expect(orderAfter("claw", "claw")).toEqual(DEFAULT_SIDEBAR_SECTION_LAYOUT.order);
	});

	it("repairs unusable stored values without losing a section", () => {
		expect(parseSidebarSectionLayout(null)).toEqual(DEFAULT_SIDEBAR_SECTION_LAYOUT);
		expect(parseSidebarSectionLayout({ schemaVersion: 99, order: ["archived"], hidden: [] })).toEqual(
			DEFAULT_SIDEBAR_SECTION_LAYOUT,
		);
		expect(
			parseSidebarSectionLayout({ schemaVersion: 1, order: ["archived", "nope", "archived"], hidden: "claw" }),
		).toEqual({ order: ["archived", "projects", "conversations", "claw"], hidden: ["claw"] });
	});
});
