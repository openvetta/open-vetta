// @vitest-environment jsdom
import { confirmDialogAtom, pageHeaderRightSlotAtom, settingsOverlayAtom } from "@shared/store/atoms";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import { createStore, Provider, useAtomValue } from "jotai";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import settings from "@/shared/i18n/locales/en/settings.json";
import { ArchivedProjectsSettings } from "./ArchivedProjectsSettings";

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { settings } } });

/** 页头操作与内容列悬浮层由设置页渲染，测试各自挂一个宿主。 */
function HeaderActions(): JSX.Element {
	return <>{useAtomValue(pageHeaderRightSlotAtom)}</>;
}

function OverlayHost(): JSX.Element {
	return <>{useAtomValue(settingsOverlayAtom)}</>;
}

function enterSelection(): void {
	fireEvent.click(screen.getByRole("button", { name: "Select" }));
}

function renderSettings(paths: readonly string[], fail: ReadonlySet<string> = new Set()) {
	const store = createStore();
	const archived = new Set(paths);
	const unarchive = vi.fn(async (path: string) => {
		if (fail.has(path)) throw new Error("busy");
		archived.delete(path);
	});
	const remove = vi.fn(async (path: string) => {
		if (fail.has(path)) throw new Error("busy");
		archived.delete(path);
	});
	vi.stubGlobal("vetta", {
		config: {
			get: async () => ({ projects: [], archivedProjects: [...archived].map((path) => ({ path })) }),
			onProjectsChanged: () => () => {},
		},
		project: { unarchive, remove, readMeta: async () => null },
		session: { onSessionsChanged: () => () => {} },
		im: { onSessionChanged: () => () => {} },
		appMonitor: { recordEvent: () => {} },
	});
	render(
		<I18nextProvider i18n={i18n}>
			<Provider store={store}>
				<ArchivedProjectsSettings />
				<HeaderActions />
				<OverlayHost />
			</Provider>
		</I18nextProvider>,
	);
	return { store, archived, unarchive, remove };
}

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("unarchives only the checked projects in one go", async () => {
	const { unarchive } = renderSettings(["/a", "/b", "/c"]);
	await screen.findByText("/a");
	// 默认不显示选框，进多选后才出现。
	expect(screen.queryByRole("checkbox")).toBeNull();
	enterSelection();
	fireEvent.click(screen.getByRole("checkbox", { name: "Select a" }));
	fireEvent.click(screen.getByRole("checkbox", { name: "Select c" }));
	fireEvent.click(screen.getAllByRole("button", { name: "Unarchive" }).at(-1)!);
	await waitFor(() => expect(screen.queryByText("/a")).toBeNull());
	expect(unarchive.mock.calls.map(([path]) => path)).toEqual(["/a", "/c"]);
	expect(screen.queryByText("/c")).toBeNull();
	expect(screen.getByText("/b")).toBeTruthy();
	// 批量操作完仍有条目可选时停在多选态，但没选中任何项时按钮置灰。
	expect((screen.getAllByRole("button", { name: "Unarchive" }).at(-1) as HTMLButtonElement).disabled).toBe(true);
});

it("selects and clears every row from the header", async () => {
	renderSettings(["/a", "/b"]);
	await screen.findByText("/a");
	enterSelection();
	fireEvent.click(screen.getAllByRole("button", { name: "Select all" })[0]);
	expect(screen.getByRole("checkbox", { name: "Select a" }).getAttribute("aria-checked")).toBe("true");
	expect(screen.getByRole("checkbox", { name: "Select b" }).getAttribute("aria-checked")).toBe("true");
	fireEvent.click(screen.getAllByRole("button", { name: "Deselect all" })[0]);
	expect(screen.getByRole("checkbox", { name: "Select a" }).getAttribute("aria-checked")).toBe("false");
});

it("selecting makes the whole row clickable", async () => {
	renderSettings(["/a"]);
	await screen.findByText("/a");
	enterSelection();
	fireEvent.click(screen.getByText("/a"));
	expect(screen.getByRole("checkbox", { name: "Select a" }).getAttribute("aria-checked")).toBe("true");
});

it("deletes the checked projects after a single confirmation", async () => {
	const { store, archived, remove } = renderSettings(["/a", "/b"]);
	await screen.findByText("/a");
	enterSelection();
	fireEvent.click(screen.getByRole("checkbox", { name: "Select a" }));
	fireEvent.click(screen.getByRole("checkbox", { name: "Select b" }));
	expect(screen.getByRole("checkbox", { name: "Select a" }).getAttribute("aria-checked")).toBe("true");
	fireEvent.click(screen.getAllByRole("button", { name: "Delete" }).at(-1)!);
	// 确认之前什么都没删：归档列表原样保留。
	expect([...archived]).toEqual(["/a", "/b"]);
	const dialog = store.get(confirmDialogAtom);
	expect(dialog?.message).toContain("2 selected projects");
	act(() => dialog?.onConfirm(false));
	await screen.findByText("No archived projects");
	expect(remove.mock.calls.map(([path]) => path)).toEqual(["/a", "/b"]);
});

it("keeps failed projects selected and says how many failed", async () => {
	renderSettings(["/a", "/b"], new Set(["/b"]));
	await screen.findByText("/a");
	enterSelection();
	fireEvent.click(screen.getByRole("checkbox", { name: "Select a" }));
	fireEvent.click(screen.getByRole("checkbox", { name: "Select b" }));
	fireEvent.click(screen.getAllByRole("button", { name: "Unarchive" }).at(-1)!);
	expect((await screen.findByRole("alert")).textContent).toBe("1 could not be processed. You can try again.");
	expect(screen.queryByText("/a")).toBeNull();
	expect(screen.getByRole("checkbox", { name: "Select b" }).getAttribute("aria-checked")).toBe("true");
});
