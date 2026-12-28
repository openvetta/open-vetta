// @vitest-environment jsdom
import { INITIAL_SPACES, spaceEditorAtom, spacesAtom } from "@shared/store/spaces";
import project from "@/shared/i18n/locales/en/project.json";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { createStore, Provider } from "jotai";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SpaceEditorDialog } from "./SpaceEditorDialog";

const i18n = createInstance();
await i18n.init({ lng: "en", fallbackLng: "en", resources: { en: { project } } });
const navigate = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@tanstack/react-router", () => ({
	useLocation: () => "/settings/spaces",
	useNavigate: () => navigate,
}));

function renderDialog(initial: typeof INITIAL_SPACES = INITIAL_SPACES, editor = {}) {
	const store = createStore();
	store.set(spacesAtom, initial);
	store.set(spaceEditorAtom, editor);
	render(
		<I18nextProvider i18n={i18n}>
			<Provider store={store}>
				<SpaceEditorDialog />
			</Provider>
		</I18nextProvider>,
	);
	return store;
}

// Radix Switch 测量自身尺寸；jsdom 没有 ResizeObserver。
class ResizeObserverStub {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}

beforeEach(() => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach(() => {
	cleanup();
	localStorage.clear();
	vi.unstubAllGlobals();
});

it("creates a workspace from just a name", () => {
	const store = renderDialog();
	fireEvent.change(screen.getByRole("textbox", { name: "Workspace name" }), { target: { value: "Launch" } });
	fireEvent.click(screen.getByRole("button", { name: "Save" }));

	// 手机端和旧版本会丢掉没有图标的空间，所以仍写入默认值。
	expect(store.get(spacesAtom).spaces).toEqual([
		{ id: expect.any(String), name: "Launch", icon: { kind: "solar", value: "folder" } },
	]);
	expect(store.get(spaceEditorAtom)).toBeNull();
});

it("stops accepting characters once the name reaches its limit", async () => {
	const store = renderDialog();
	await userEvent.setup().type(screen.getByRole("textbox", { name: "Workspace name" }), "abcdefghijklmnopqrstuvwxyz");
	expect(screen.getByText("20/20")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	expect(store.get(spacesAtom).spaces[0].name).toBe("abcdefghijklmnopqrst");
});

it("leaves an icon chosen in an earlier version untouched when renaming", () => {
	const existing = { id: "work", name: "Work", icon: { kind: "emoji", value: "🎮" } };
	const store = renderDialog({ ...INITIAL_SPACES, spaces: [existing] }, { space: existing });
	fireEvent.change(screen.getByRole("textbox", { name: "Workspace name" }), { target: { value: "Studio" } });
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	expect(store.get(spacesAtom).spaces).toEqual([{ ...existing, name: "Studio" }]);
});

it("turns sibling project visibility on by default for a new workspace", () => {
	const store = renderDialog();
	const toggle = screen.getByRole("switch", { name: "Conversations can see projects in this space" });
	expect(toggle.getAttribute("aria-checked")).toBe("true");
	expect(screen.getByText(/SSH remote projects aren't included/)).toBeTruthy();

	fireEvent.change(screen.getByRole("textbox", { name: "Workspace name" }), { target: { value: "Launch" } });
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	expect(store.get(spacesAtom).spaces[0]).not.toHaveProperty("siblingProjects");
});

it("saves a workspace with sibling project visibility turned off", () => {
	const store = renderDialog();
	fireEvent.change(screen.getByRole("textbox", { name: "Workspace name" }), { target: { value: "Client" } });
	fireEvent.click(screen.getByRole("switch", { name: "Conversations can see projects in this space" }));
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	expect(store.get(spacesAtom).spaces[0]).toMatchObject({ name: "Client", siblingProjects: false });
});

it("shows and re-enables the switch of an existing workspace that had it off", () => {
	const existing = {
		id: "client",
		name: "Client",
		icon: { kind: "solar" as const, value: "case" as const },
		siblingProjects: false,
	};
	const store = renderDialog({ ...INITIAL_SPACES, spaces: [existing] }, { space: existing });
	const toggle = screen.getByRole("switch", { name: "Conversations can see projects in this space" });
	expect(toggle.getAttribute("aria-checked")).toBe("false");

	fireEvent.click(toggle);
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	expect(store.get(spacesAtom).spaces).toEqual([
		{ id: "client", name: "Client", icon: { kind: "solar", value: "case" } },
	]);
});

it("keeps sibling project visibility off when only the name of a workspace changes", () => {
	const existing = {
		id: "client",
		name: "Client",
		icon: { kind: "solar" as const, value: "case" as const },
		siblingProjects: false,
	};
	const store = renderDialog({ ...INITIAL_SPACES, spaces: [existing] }, { space: existing });
	fireEvent.change(screen.getByRole("textbox", { name: "Workspace name" }), { target: { value: "Client A" } });
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	expect(store.get(spacesAtom).spaces).toEqual([{ ...existing, name: "Client A" }]);
});
