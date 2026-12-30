// @vitest-environment jsdom
import { createStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 重新加载模块并新建 store，相当于重启应用。 */
async function launch() {
	vi.resetModules();
	const atoms = await import("./standalone-activity-atoms");
	const { enterStandaloneModeAtom, exitStandaloneModeAtom } = await import("./activity-tab-actions-atoms");
	const store = createStore();
	const openSession = (scope: string) =>
		store.set(atoms.standaloneActivityHostAtom, {
			scope,
			workspaceId: "/project",
			tabs: [
				{ key: "file", label: "File" },
				{ key: "browser", label: "Browser" },
			],
			offBar: [],
		});
	return {
		openSession,
		enter: (key: "file" | "browser") => store.set(enterStandaloneModeAtom, key),
		exit: () => store.set(exitStandaloneModeAtom),
		setDefault: (layout: "split" | "standalone") => store.set(atoms.defaultSessionLayoutAtom, layout),
		view: () => {
			const { enabled, tabs, active } = store.get(atoms.standaloneActivityViewAtom);
			return { enabled, tabs: tabs.map((tab) => tab.key), active };
		},
	};
}

describe("standalone layout across restarts", () => {
	beforeEach(() => localStorage.clear());

	it("brings each session back in the layout it was left in", async () => {
		const before = await launch();
		before.openSession("a");
		before.enter("file");
		before.enter("browser");
		before.openSession("b");
		before.enter("file");
		before.exit();

		const after = await launch();
		after.openSession("a");
		expect(after.view()).toEqual({ enabled: true, tabs: ["file", "browser"], active: "browser" });
		after.openSession("b");
		expect(after.view().enabled).toBe(false);
		after.openSession("new");
		expect(after.view().enabled).toBe(false);
	});

	it("starts in the split layout when the stored record is unreadable", async () => {
		for (const stored of [
			"{",
			"[]",
			JSON.stringify({ schemaVersion: 1, scopes: [null, { scope: "a", enabled: true }] }),
		]) {
			localStorage.setItem("vetta-standalone-activity", stored);
			const app = await launch();
			app.openSession("a");
			expect(app.view().enabled).toBe(false);
		}
	});
});

describe("default session layout", () => {
	beforeEach(() => localStorage.clear());

	it("applies to sessions the user never switched and survives a restart", async () => {
		const before = await launch();
		before.openSession("switched");
		before.enter("file");
		before.exit();
		before.setDefault("standalone");

		const after = await launch();
		after.openSession("untouched");
		expect(after.view()).toEqual({ enabled: true, tabs: [], active: null });
		after.openSession("switched");
		expect(after.view().enabled).toBe(false);
	});

	it("lets a session leave the default standalone layout", async () => {
		const app = await launch();
		app.setDefault("standalone");
		app.openSession("a");
		app.exit();
		expect(app.view().enabled).toBe(false);
	});
});
