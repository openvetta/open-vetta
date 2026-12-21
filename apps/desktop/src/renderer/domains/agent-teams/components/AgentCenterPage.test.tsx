// @vitest-environment jsdom

import type { AgentBlueprint, AgentProfile, CreateAgentProfileInput, UpdateAgentProfileInput } from "@/shared/agent-profiles";
import { confirmDialogAtom } from "@shared/store/atoms";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentProfileEditInput } from "../hooks/useAgentCenterModel";
import { AgentCenterPage } from "./AgentCenterPage";

const router = vi.hoisted(() => ({
	search: {} as { agent?: string },
	navigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => router.navigate,
	useSearch: () => router.search,
}));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		i18n: { language: "zh" },
		t: (key: string, values?: Record<string, string | number>) =>
			values ? `${key}:${Object.values(values).join(":")}` : key,
	}),
}));
// 抽屉表单自身的编辑与保存由 AgentProfileEditor.test 覆盖；这里只替它把一份草稿交回页面。
vi.mock("./AgentProfileSheet", () => ({
	AgentProfileSheet: (props: {
		readonly agent?: AgentProfile;
		readonly onCreate?: (input: AgentProfileEditInput) => Promise<AgentProfile | undefined>;
		readonly onSave: (agent: AgentProfile, input: AgentProfileEditInput) => Promise<AgentProfile>;
		readonly onDelete?: () => void;
	}) => {
		const draft = (name: string): AgentProfileEditInput => ({
			name,
			description: "drafted",
			mentionHandle: props.agent?.mentionHandle ?? "",
			systemPrompt: "",
			abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		});
		return (
			<div>
				<button type="button" onClick={() => void props.onCreate?.(draft("Writer"))}>
					sheet-create
				</button>
				{props.agent && (
					<button type="button" onClick={() => void props.onSave(props.agent!, draft("Renamed"))}>
						sheet-save
					</button>
				)}
				{props.onDelete && (
					<button type="button" onClick={props.onDelete}>
						sheet-delete
					</button>
				)}
			</div>
		);
	},
}));

const blueprint: AgentBlueprint = {
	id: "builder",
	nameKey: "",
	descriptionKey: "",
	systemPrompt: "",
	defaultAbilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
};

function profile(id: string, name: string, overrides: Partial<AgentProfile> = {}): AgentProfile {
	return {
		id,
		revision: 1,
		name,
		description: "",
		mentionHandle: id,
		blueprintId: blueprint.id,
		abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		createdAt: 1,
		updatedAt: 1,
		...overrides,
	};
}

/** 只在 preload 边界造假：档案库是一份内存列表，其余能力目录为空。 */
function installProfilesApi(initial: readonly AgentProfile[]) {
	let profiles = [...initial];
	const listeners = new Set<() => void>();
	const api = {
		list: vi.fn(async () => profiles),
		listBlueprints: vi.fn(async () => [blueprint]),
		create: vi.fn(async (input: CreateAgentProfileInput) => {
			const created = profile(`created-${profiles.length}`, input.name, {
				description: input.description ?? "",
				mentionHandle: input.mentionHandle,
			});
			profiles = [...profiles, created];
			return created;
		}),
		update: vi.fn(async (id: string, input: UpdateAgentProfileInput) => {
			const current = profiles.find((item) => item.id === id)!;
			const updated = { ...current, ...input, revision: current.revision + 1 };
			profiles = profiles.map((item) => (item.id === id ? updated : item));
			return updated;
		}),
		delete: vi.fn(async (id: string) => {
			profiles = profiles.filter((item) => item.id !== id);
		}),
		uploadAvatar: vi.fn(),
		onChanged: (listener: () => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	vi.stubGlobal("vetta", {
		agentProfiles: api,
		skills: { list: async () => [], getMarketManifest: async () => ({}) },
		mcp: { get: async () => ({ mcpServers: {} }) },
		plugins: { listAll: async () => [] },
	});
	return {
		api,
		/** 主进程重铺插件预设：直接改库再广播。 */
		replace(next: readonly AgentProfile[]) {
			profiles = [...next];
			for (const listener of [...listeners]) listener();
		},
	};
}

function renderPage() {
	const store = createStore();
	render(
		<Provider store={store}>
			<AgentCenterPage />
		</Provider>,
	);
	return store;
}

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	router.search = {};
	router.navigate.mockReset();
});

describe("AgentCenterPage", () => {
	it("lists the profile library and nothing about teams", async () => {
		installProfilesApi([profile("researcher", "Researcher"), profile("auditor", "Auditor")]);
		renderPage();

		expect(await screen.findByRole("button", { name: "Researcher" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Auditor" })).toBeTruthy();
		expect(screen.queryByText(/team/i)).toBeNull();
	});

	it("opens a profile from its card", async () => {
		installProfilesApi([profile("researcher", "Researcher")]);
		renderPage();

		await userEvent.click(await screen.findByRole("button", { name: "Researcher" }));
		expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { agent: "researcher" } }));
	});

	it("creates a profile through the profile API and shows it in the library", async () => {
		const { api } = installProfilesApi([profile("researcher", "Researcher")]);
		router.search = { agent: "new" };
		renderPage();

		await userEvent.click(await screen.findByRole("button", { name: "sheet-create" }));

		expect(api.create).toHaveBeenCalledWith(
			expect.objectContaining({ name: "Writer", description: "drafted", blueprintId: "builder" }),
		);
		expect(await screen.findByRole("button", { name: "Writer" })).toBeTruthy();
	});

	it("saves edits with the profile's revision and shows the new name", async () => {
		const { api } = installProfilesApi([profile("researcher", "Researcher", { revision: 4 })]);
		router.search = { agent: "researcher" };
		renderPage();

		await userEvent.click(await screen.findByRole("button", { name: "sheet-save" }));

		expect(api.update).toHaveBeenCalledWith(
			"researcher",
			expect.objectContaining({ expectedRevision: 4, name: "Renamed" }),
		);
		expect(await screen.findByRole("button", { name: "Renamed" })).toBeTruthy();
	});

	it("deletes a profile after confirmation, with no team cascade", async () => {
		const { api } = installProfilesApi([profile("researcher", "Researcher", { revision: 3 })]);
		router.search = { agent: "researcher" };
		const store = renderPage();

		await userEvent.click(await screen.findByRole("button", { name: "sheet-delete" }));
		const dialog = store.get(confirmDialogAtom);
		expect(dialog?.message).toBe("library.deleteMessage:Researcher");
		expect(screen.getByRole("button", { name: "Researcher" })).toBeTruthy();

		await act(async () => dialog?.onConfirm(false));

		expect(api.delete).toHaveBeenCalledWith("researcher", { expectedRevision: 3 });
		await waitFor(() => expect(screen.queryByRole("button", { name: "Researcher" })).toBeNull());
		expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ search: {} }));
	});

	it("does not offer deletion for a plugin-provided profile", async () => {
		installProfilesApi([
			profile("designer", "Designer", { source: { kind: "plugin", pluginId: "vetta-ui-design" } }),
		]);
		router.search = { agent: "designer" };
		renderPage();

		expect(await screen.findByRole("button", { name: "sheet-save" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "sheet-delete" })).toBeNull();
	});

	it("picks up the new library when a plugin reapplies its presets", async () => {
		const library = installProfilesApi([profile("researcher", "Researcher")]);
		renderPage();
		await screen.findByRole("button", { name: "Researcher" });

		// 装插件、禁用插件、开发态热重载都走这条事件；不听它，列表要等到重启 App 才变。
		act(() => library.replace([profile("researcher", "Researcher"), profile("designer", "Designer")]));

		expect(await screen.findByRole("button", { name: "Designer" })).toBeTruthy();
	});
});
