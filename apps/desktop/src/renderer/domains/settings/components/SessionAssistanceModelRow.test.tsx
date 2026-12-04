// @vitest-environment jsdom

import { toastsAtom } from "@shared/store/toast-atoms";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
	DesktopSessionAssistancePatch,
	DesktopSessionAssistancePreference,
	DesktopSessionAssistancePreferences,
} from "../../../../shared/session-assistance-preferences";
import { SessionAssistanceModelRow } from "./SessionAssistanceModelRow";
import { useSessionAssistanceSettingsModel } from "./useSessionAssistanceSettingsModel";

const catalog = vi.hoisted(() => ({ revalidate: vi.fn(async () => undefined) }));
const modelOptions = vi.hoisted(() => {
	const visionModel = {
		provider: "provider",
		modelId: "vision",
		displayName: "Image Model",
		key: "provider/vision",
		supportsImage: true,
	};
	const thinkingModel = {
		provider: "provider",
		modelId: "thinker",
		displayName: "Thinking Model",
		key: "provider/thinker",
		reasoning: true,
		reasoningLevels: ["low", "high"],
		defaultReasoningLevel: "low",
	};
	return {
		options: [visionModel, thinkingModel],
		grouped: new Map([["provider", [visionModel, thinkingModel]]]),
		defaultKey: "provider/vision",
		iconFor: () => "provider-icon",
		labelFor: () => "Provider",
	};
});

vi.mock("@shared/store/model-catalog", () => ({ modelCatalog: catalog }));
vi.mock("@shared/components/ModelSelect/useModelOptions", () => ({
	useModelOptions: () => modelOptions,
}));
vi.mock("react-i18next", () => {
	// 与真实 react-i18next 一样返回稳定的 t，避免读取 effect 随每次渲染重跑。
	const t = (key: string, values?: { defaultValue?: string }) => values?.defaultValue ?? key;
	return { useTranslation: () => ({ t }) };
});

const TITLE_MODEL = "agentSettings.sessionAssistance.titleModel";
const PREDICTION_MODEL = "agentSettings.sessionAssistance.promptPredictionModel";
const FOLLOW_SESSION = "agentSettings.sessionAssistance.followSession";
const THINKER = "provider/thinker";
const VISION = "provider/vision";

interface ConfigPatch {
	sessionAssistance?: DesktopSessionAssistancePatch;
}

function applyGroup(
	current: DesktopSessionAssistancePreference | undefined,
	patched: DesktopSessionAssistancePreference | null | undefined,
): DesktopSessionAssistancePreference | undefined {
	if (patched === undefined) return current;
	return patched ?? undefined;
}

/** 外部 config API 的内存替身：与主进程约定一致，每组整体替换、null 清除、省略的组保持。 */
function installConfig(initial: DesktopSessionAssistancePreferences = {}) {
	let state: DesktopSessionAssistancePreferences = initial;
	const get = vi.fn(async () => ({ sessionAssistance: state }));
	const set = vi.fn(async (patch: ConfigPatch): Promise<void> => {
		const groups = patch.sessionAssistance ?? {};
		const title = applyGroup(state.title, groups.title);
		const promptPrediction = applyGroup(state.promptPrediction, groups.promptPrediction);
		state = { ...(title ? { title } : {}), ...(promptPrediction ? { promptPrediction } : {}) };
	});
	(window as unknown as { vetta: unknown }).vetta = {
		config: { get, set },
		appMonitor: { recordEvent: vi.fn() },
	};
	return {
		get,
		set,
		state: () => state,
	};
}

function Subject(): JSX.Element {
	const model = useSessionAssistanceSettingsModel();
	return (
		<>
			<SessionAssistanceModelRow model={model} task="title" />
			<SessionAssistanceModelRow model={model} task="promptPrediction" border={false} />
		</>
	);
}

function trigger(name: string): HTMLButtonElement {
	return screen.getByRole("button", { name }) as HTMLButtonElement;
}

/** 首次读取完成后选择器才可用。 */
async function renderReady(): Promise<{ unmount: () => void }> {
	const view = render(<Subject />);
	await waitFor(() => {
		expect(trigger(TITLE_MODEL).disabled).toBe(false);
		expect(trigger(PREDICTION_MODEL).disabled).toBe(false);
	});
	return view;
}

type User = ReturnType<typeof userEvent.setup>;

async function pickModel(user: User, row: string, model: RegExp | string): Promise<void> {
	await user.click(trigger(row));
	await user.click(await screen.findByRole("menuitem", { name: model }));
}

/** 带推理档位的模型选中后菜单保持打开；切到另一组前先关掉。 */
async function closeMenu(user: User): Promise<void> {
	if (screen.queryByRole("searchbox")) await user.keyboard("{Escape}");
	await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull());
}

function toasts() {
	return getDefaultStore().get(toastsAtom);
}

class ResizeObserverStub {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}

beforeEach(() => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	HTMLElement.prototype.scrollIntoView = vi.fn();
	getDefaultStore().set(toastsAtom, []);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("session assistance model settings", () => {
	it("follows the session until a model is picked, then saves each group's model and reasoning on its own", async () => {
		const config = installConfig();
		const user = userEvent.setup();
		await renderReady();
		expect(trigger(TITLE_MODEL).textContent).toContain(FOLLOW_SESSION);
		expect(trigger(PREDICTION_MODEL).textContent).toContain(FOLLOW_SESSION);

		await pickModel(user, TITLE_MODEL, /Thinking Model/);
		await waitFor(() =>
			expect(config.set).toHaveBeenLastCalledWith({ sessionAssistance: { title: { modelKey: THINKER } } }),
		);
		// 没选过档位时，共享选择器显示该模型自己的默认档位。
		expect(trigger(TITLE_MODEL).textContent).toContain("low");

		await user.click(await screen.findByRole("menuitem", { name: "high" }));
		await waitFor(() =>
			expect(config.set).toHaveBeenLastCalledWith({
				sessionAssistance: { title: { modelKey: THINKER, reasoning: "high" } },
			}),
		);
		await closeMenu(user);

		await pickModel(user, PREDICTION_MODEL, /Image Model/);
		await waitFor(() =>
			expect(config.set).toHaveBeenLastCalledWith({ sessionAssistance: { promptPrediction: { modelKey: VISION } } }),
		);
		await closeMenu(user);

		expect(trigger(TITLE_MODEL).textContent).toContain("Thinking Model");
		expect(trigger(TITLE_MODEL).textContent).toContain("high");
		expect(trigger(PREDICTION_MODEL).textContent).toContain("Image Model");
		expect(config.set.mock.calls).toHaveLength(3);
		// 每次只写 sessionAssistance 里的一组，不碰主聊天的模型设置。
		for (const [patch] of config.set.mock.calls) {
			expect(Object.keys(patch)).toEqual(["sessionAssistance"]);
			expect(Object.keys(patch.sessionAssistance ?? {})).toHaveLength(1);
		}
		expect(config.state()).toEqual({
			title: { modelKey: THINKER, reasoning: "high" },
			promptPrediction: { modelKey: VISION },
		});
	});

	it("restores saved choices after remount, drops the old reasoning on model switch and clears back to the session", async () => {
		const config = installConfig({
			title: { modelKey: THINKER, reasoning: "high" },
			promptPrediction: { modelKey: VISION },
		});
		const user = userEvent.setup();
		const first = await renderReady();
		expect(trigger(TITLE_MODEL).textContent).toContain("Thinking Model");
		expect(trigger(TITLE_MODEL).textContent).toContain("high");
		first.unmount();

		const second = await renderReady();
		expect(trigger(TITLE_MODEL).textContent).toContain("high");
		expect(trigger(PREDICTION_MODEL).textContent).toContain("Image Model");

		await pickModel(user, TITLE_MODEL, /Image Model/);
		await waitFor(() =>
			expect(config.set).toHaveBeenLastCalledWith({ sessionAssistance: { title: { modelKey: VISION } } }),
		);
		await closeMenu(user);

		// 换回原模型也不沿用之前保存的 high，回到模型默认档位。
		await pickModel(user, TITLE_MODEL, /Thinking Model/);
		await waitFor(() =>
			expect(config.set).toHaveBeenLastCalledWith({ sessionAssistance: { title: { modelKey: THINKER } } }),
		);
		expect(trigger(TITLE_MODEL).textContent).toContain("low");
		expect(trigger(TITLE_MODEL).textContent).not.toContain("high");

		await user.click(await screen.findByRole("menuitem", { name: FOLLOW_SESSION }));
		await waitFor(() => expect(config.set).toHaveBeenLastCalledWith({ sessionAssistance: { title: null } }));
		await closeMenu(user);
		expect(trigger(TITLE_MODEL).textContent).toContain(FOLLOW_SESSION);
		expect(trigger(TITLE_MODEL).textContent).not.toContain("Thinking Model");
		expect(config.state()).toEqual({ promptPrediction: { modelKey: VISION } });
		second.unmount();

		await renderReady();
		expect(trigger(TITLE_MODEL).textContent).toContain(FOLLOW_SESSION);
		expect(trigger(PREDICTION_MODEL).textContent).toContain("Image Model");
	});

	it("does not undo a newer choice when an older save fails", async () => {
		const config = installConfig();
		let rejectFirstSave: ((error: Error) => void) | undefined;
		config.set.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectFirstSave = reject; }));
		const user = userEvent.setup();
		await renderReady();

		await pickModel(user, TITLE_MODEL, /Thinking Model/);
		await user.click(await screen.findByRole("menuitem", { name: /Thinking Model/ }));
		await user.click(await screen.findByRole("menuitem", { name: "high" }));
		await waitFor(() => expect(config.state()).toEqual({ title: { modelKey: THINKER, reasoning: "high" } }));
		expect(config.set.mock.calls.map(([patch]) => patch.sessionAssistance)).toEqual([
			{ title: { modelKey: THINKER } },
			{ title: { modelKey: THINKER, reasoning: "high" } },
		]);
		rejectFirstSave?.(new Error("earlier save failed"));
		await closeMenu(user);
		expect(trigger(TITLE_MODEL).textContent).toContain("high");
		expect(toasts()).toEqual([]);
	});

	it("reports a failed save and restores the last saved choice", async () => {
		const config = installConfig({ promptPrediction: { modelKey: VISION } });
		config.set.mockRejectedValueOnce(new Error("disk full"));
		const user = userEvent.setup();
		await renderReady();

		await pickModel(user, PREDICTION_MODEL, /Thinking Model/);
		await waitFor(() =>
			expect(toasts()).toContainEqual(
				expect.objectContaining({
					variant: "error",
					title: "agentSettings.sessionAssistance.saveFailed",
					message: "disk full",
				}),
			),
		);
		await closeMenu(user);
		expect(trigger(PREDICTION_MODEL).textContent).toContain("Image Model");
		expect(config.state()).toEqual({ promptPrediction: { modelKey: VISION } });

		await pickModel(user, PREDICTION_MODEL, /Thinking Model/);
		await waitFor(() => expect(config.state()).toEqual({ promptPrediction: { modelKey: THINKER } }));
	});

	it("reports a failed load and still lets the user pick a model", async () => {
		const config = installConfig();
		config.get.mockRejectedValueOnce(new Error("ipc unavailable"));
		const user = userEvent.setup();
		await renderReady();
		expect(toasts()).toContainEqual(
			expect.objectContaining({
				variant: "error",
				title: "agentSettings.sessionAssistance.loadFailed",
				message: "ipc unavailable",
			}),
		);

		await pickModel(user, TITLE_MODEL, /Image Model/);
		await waitFor(() =>
			expect(config.set).toHaveBeenLastCalledWith({ sessionAssistance: { title: { modelKey: VISION } } }),
		);
	});
});
