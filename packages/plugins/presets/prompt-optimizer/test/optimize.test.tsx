// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
	ConversationMessage,
	PluginAiCompleteRequest,
	PluginAiStreamOptions,
	PluginComposerDraftApi,
} from "@vetta-org/plugin-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelOptimize, confirmPreset, getFlowState, startOptimize } from "../src/flow";
import { OptimizeStage } from "../src/OptimizeStage";
import { buildOptimizeRequest, cleanOptimizedText, conversationExcerpt } from "../src/optimize";
import { setRuntime } from "../src/runtime";
import { useOptimizeAction } from "../src/useOptimizeAction";
import { type OptimizerSettings, defaultSettings, parseSettings } from "../src/settings";

vi.mock("@vetta-org/plugin-sdk", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@vetta-org/plugin-sdk")>();
	return {
		...actual,
		useTranslation: () => ({
			t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
			locale: "en",
		}),
	};
});

/** 模型是外部边界：按调用顺序给出预设的回答，流式时先吐一半再吐全文。 */
interface FakeModel {
	answers: string[];
	requests: PluginAiCompleteRequest[];
	/** 每次调用在这里排队，测试决定什么时候放行。 */
	gates: Array<() => void>;
	hold: boolean;
}
let model: FakeModel;
let notices: Array<{ message: string; variant?: string; modelSettingsAction?: () => void }>;
let stored: OptimizerSettings;
let settingsOpened = 0;
/** 当前会话里已有的消息，旧的在前。 */
let conversation: ConversationMessage[];

function message(role: ConversationMessage["role"], text: string): ConversationMessage {
	return { id: `${role}-${text.slice(0, 8)}`, role, text };
}

function setup(settings: Partial<OptimizerSettings>): void {
	model = { answers: [], requests: [], gates: [], hold: false };
	settingsOpened = 0;
	notices = [];
	conversation = [];
	stored = { ...defaultSettings((key) => key), ...settings };
	setRuntime({
		ai: {
			stream: async (request: PluginAiCompleteRequest, options?: PluginAiStreamOptions) => {
				const index = model.requests.length;
				model.requests.push(request);
				const answer = model.answers[index] ?? "";
				if (model.hold) await new Promise<void>((resolve) => model.gates.push(resolve));
				if (options?.signal?.aborted) throw new DOMException("aborted", "AbortError");
				if (answer === "!fail") throw new Error("provider down");
				options?.onTextDelta?.({ delta: answer.slice(0, 3), text: answer.slice(0, 3) });
				return { modelKey: "m", text: answer, stopReason: "stop", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
			},
		} as never,
		storage: {
			readFile: async () => JSON.stringify(stored),
			writeFile: async (_path: string, data: string) => {
				stored = JSON.parse(data);
				return { revision: "1", changedPaths: [] };
			},
		} as never,
		i18n: { locale: "en", t: (key: string) => key } as never,
		notify: (options) => notices.push(options),
		openSettings: () => {
			settingsOpened += 1;
		},
		recentMessages: (limit) => conversation.slice(-limit),
	});
}

/** 输入框：读到的是此刻的内容，替换后内容就变了。 */
function composer(initial: string): PluginComposerDraftApi & { text: string } {
	const box = {
		text: initial,
		read: () => box.text,
		replace: (next: string) => {
			box.text = next;
		},
	};
	return box;
}

function releaseAll(): void {
	for (const release of model.gates.splice(0)) release();
}

// 舞台列表用宿主的 ScrollFade，它靠 ResizeObserver 判断要不要渐隐；jsdom 没有，给个不触发的空实现。
globalThis.ResizeObserver ??= class {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
};

beforeEach(() => {
	setup({});
});

afterEach(() => {
	cancelOptimize();
	cleanup();
});

describe("direct optimization", () => {
	it("rewrites the draft in place when one result is asked for", async () => {
		setup({ mode: "direct", guidance: "Answer in English", resultCount: 1 });
		model.answers = ["```\nFix the login bug and add a regression test.\n```"];
		model.hold = true;
		const box = composer("修一下登录");

		const started = startOptimize(box);
		await waitFor(() => expect(model.gates).toHaveLength(1));
		// 生成中：按钮转圈（不开舞台），草稿还没动。
		expect(getFlowState()).toMatchObject({ phase: "results", staged: false });
		expect(box.text).toBe("修一下登录");

		releaseAll();
		await started;
		await waitFor(() => expect(getFlowState().phase).toBe("idle"));
		expect(box.text).toBe("Fix the login bug and add a regression test.");
		expect(model.requests[0].prompt).toContain("Answer in English");
		expect(model.requests[0].prompt).toContain("修一下登录");
	});

	it("does not overwrite a draft the user kept editing; it offers the result on the stage instead", async () => {
		setup({ mode: "direct", resultCount: 1 });
		model.answers = ["A clearer prompt"];
		model.hold = true;
		const box = composer("first idea");
		render(<OptimizeStage />);

		void startOptimize(box);
		await waitFor(() => expect(model.gates).toHaveLength(1));
		box.text = "first idea, and one more thing";
		await act(async () => releaseAll());

		expect(await screen.findByText("A clearer prompt")).toBeTruthy();
		expect(box.text).toBe("first idea, and one more thing");
		await userEvent.click(screen.getByRole("button", { name: "stage.use" }));
		expect(box.text).toBe("A clearer prompt");
	});

	it("leaves the draft untouched and tells the user when every attempt fails", async () => {
		setup({ mode: "direct", resultCount: 1 });
		model.answers = ["!fail"];
		const box = composer("keep me");
		await startOptimize(box);
		await waitFor(() => expect(getFlowState().phase).toBe("idle"));
		expect(box.text).toBe("keep me");
		expect(notices).toEqual([expect.objectContaining({ message: "notice.failed", variant: "error" })]);
		// 所选模型失效时，宿主的「更换模型」按钮要能把用户带到本插件的设置页。
		notices[0]?.modelSettingsAction?.();
		expect(settingsOpened).toBe(1);
	});

	it("asks the user to type something first when the draft is empty", async () => {
		await startOptimize(composer("   "));
		expect(getFlowState().phase).toBe("idle");
		expect(model.requests).toHaveLength(0);
		expect(notices).toEqual([expect.objectContaining({ message: "notice.emptyDraft", variant: "info" })]);
	});
});

describe("referring to the current conversation", () => {
	it("sends the recent conversation along by default, and nothing of it once turned off", async () => {
		setup({ mode: "direct", resultCount: 1 });
		conversation = [message("user", "加一个缓存层"), message("assistant", "建议用内存 LRU 缓存，放在 service 层。")];
		model.answers = ["Rewrite", "Rewrite"];

		await startOptimize(composer("把上面那个方案改成用 Redis"));
		await waitFor(() => expect(getFlowState().phase).toBe("idle"));
		const prompt = model.requests[0].prompt;
		expect(prompt).toContain("<conversation>");
		expect(prompt).toContain("建议用内存 LRU 缓存");
		// 对话在前、草稿在后，模型先看懂上下文再改写。
		expect(prompt.indexOf("<conversation>")).toBeLessThan(prompt.indexOf("<draft>"));

		stored = { ...stored, useConversation: false };
		await startOptimize(composer("把上面那个方案改成用 Redis"));
		await waitFor(() => expect(model.requests).toHaveLength(2));
		expect(model.requests[1].prompt).not.toContain("LRU");
		expect(model.requests[1].prompt).not.toContain("<conversation>");
	});

	it("a new conversation adds nothing to the request", async () => {
		setup({ mode: "direct", resultCount: 1 });
		model.answers = ["Rewrite"];
		await startOptimize(composer("写个登录页"));
		await waitFor(() => expect(getFlowState().phase).toBe("idle"));
		expect(model.requests[0].prompt).not.toContain("<conversation>");
	});

	it("uses the conversation as it was when the button was clicked, even if it moves on while picking a direction", async () => {
		setup({ mode: "options", resultCount: 1 });
		conversation = [message("assistant", "方案 A：拆成两个服务")];
		model.answers = ["Rewrite"];

		await startOptimize(composer("按上面的做"));
		expect(getFlowState().phase).toBe("choosing");
		conversation = [...conversation, message("assistant", "方案 B：保持单体")];
		confirmPreset();
		await waitFor(() => expect(model.requests).toHaveLength(1));
		expect(model.requests[0].prompt).toContain("方案 A");
		expect(model.requests[0].prompt).not.toContain("方案 B");
	});

	it("keeps the excerpt small: recent text messages only, long ones cut in the middle, capped in total", () => {
		expect(conversationExcerpt([])).toBeNull();
		expect(conversationExcerpt([message("assistant", "  "), message("compaction", "summary")])).toBeNull();

		const many = Array.from({ length: 10 }, (_, index) => message(index % 2 ? "assistant" : "user", `turn ${index}`));
		const recent = conversationExcerpt(many) ?? "";
		expect(recent).not.toContain("turn 3");
		expect(recent.startsWith("[user]\nturn 4")).toBe(true);
		expect(recent.endsWith("[assistant]\nturn 9")).toBe(true);

		const long = `开头说要做什么${"x".repeat(5000)}最后的结论`;
		const clipped = conversationExcerpt([message("assistant", long)]) ?? "";
		expect(clipped).toContain("开头说要做什么");
		expect(clipped).toContain("最后的结论");
		expect(clipped).toContain("…");
		expect(clipped.length).toBeLessThan(1600);

		const huge = Array.from({ length: 6 }, (_, index) => message("assistant", `${index}${"y".repeat(3000)}`));
		expect((conversationExcerpt(huge) ?? "").length).toBeLessThanOrEqual(4200);
	});
});

describe("options optimization on the stage", () => {
	it("pick a direction, then pick one of several versions to put back", async () => {
		setup({ mode: "options", resultCount: 3 });
		model.answers = ["Version one", "!fail", "Version three"];
		const box = composer("make the button nicer");
		render(<OptimizeStage />);

		await act(async () => startOptimize(box));
		// 舞台列出用户设置里的方向，默认选中第一个。
		const directions = await screen.findAllByRole("radio");
		expect(directions.map((card) => card.textContent)).toEqual([
			"preset.clear.namepreset.clear.instruction",
			"preset.specific.namepreset.specific.instruction",
			"preset.structured.namepreset.structured.instruction",
		]);
		await userEvent.click(screen.getByRole("radio", { name: /preset\.specific\.name/ }));
		await userEvent.click(screen.getByRole("button", { name: "stage.optimize" }));

		// 同一个舞台换成三个候选；失败的那一个不能选。
		expect(await screen.findByText("Version three")).toBeTruthy();
		expect(model.requests).toHaveLength(3);
		expect(model.requests[0].prompt).toContain("preset.specific.instruction");
		const failed = screen.getByRole("radio", { name: /stage\.candidateFailed/ }) as HTMLButtonElement;
		expect(failed.disabled).toBe(true);

		await userEvent.click(screen.getByRole("radio", { name: /Version three/ }));
		await userEvent.click(screen.getByRole("button", { name: "stage.use" }));
		expect(box.text).toBe("Version three");
		await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
	});

	it("closing the stage stops generation and keeps the draft", async () => {
		setup({ mode: "direct", resultCount: 2 });
		model.answers = ["one", "two"];
		model.hold = true;
		const box = composer("draft");
		render(<OptimizeStage />);

		await act(async () => {
			void startOptimize(box);
		});
		await screen.findByRole("radiogroup");
		await userEvent.click(screen.getByRole("button", { name: "stage.cancel" }));
		await act(async () => releaseAll());

		expect(getFlowState().phase).toBe("idle");
		expect(screen.queryByRole("radiogroup")).toBeNull();
		expect(box.text).toBe("draft");
	});

	it("the stage's settings shortcut closes the stage, stops generation and opens the settings page", async () => {
		setup({ mode: "direct", resultCount: 2 });
		model.answers = ["one", "two"];
		model.hold = true;
		const box = composer("draft");
		render(<OptimizeStage />);

		await act(async () => {
			void startOptimize(box);
		});
		await screen.findByRole("radiogroup");
		await userEvent.click(screen.getByRole("button", { name: "stage.settings" }));
		await act(async () => releaseAll());

		expect(settingsOpened).toBe(1);
		expect(getFlowState().phase).toBe("idle");
		expect(screen.queryByRole("radiogroup")).toBeNull();
		expect(box.text).toBe("draft");
	});

	it("without usable options it explains where to add them instead of opening an empty stage", async () => {
		setup({ mode: "options", presets: [{ id: "x", name: "Half done", instruction: " " }] });
		await startOptimize(composer("draft"));
		expect(getFlowState().phase).toBe("idle");
		expect(notices).toEqual([expect.objectContaining({ message: "notice.noPresets" })]);
	});
});

describe("input-box button", () => {
	it("stays clickable with an empty draft and its hover card explains it and offers a settings shortcut", () => {
		const { result } = renderHook(() =>
			useOptimizeAction({ surface: "conversation", cwd: null, hasDraft: false, draft: composer("") }),
		);
		expect(result.current.disabled).toBeUndefined();
		expect(result.current.tooltipDescription).toBe("action.description");
		expect(result.current.tooltipLinks?.map((link) => link.label)).toEqual(["action.settings"]);

		result.current.tooltipLinks?.[0].onSelect();
		expect(settingsOpened).toBe(1);
	});
});

describe("settings and model request", () => {
	it("reads hand-edited or old settings without throwing", () => {
		const fallback = defaultSettings((key) => key);
		expect(parseSettings({ mode: "weird", resultCount: 99, presets: [{ id: 1 }] }, fallback)).toEqual({
			...fallback,
			mode: "direct",
			resultCount: 5,
			presets: [],
		});
		expect(parseSettings(null, fallback)).toBe(fallback);
	});

	it("follows the default model unless one is chosen, and strips a wrapping fence or quotes only", () => {
		expect(buildOptimizeRequest("d", "", null)).not.toHaveProperty("modelKey");
		expect(buildOptimizeRequest("d", "", "openai/gpt-5").modelKey).toBe("openai/gpt-5");
		expect(cleanOptimizedText("“Do X”")).toBe("Do X");
		expect(cleanOptimizedText("Use `code` and \"quotes\" inside")).toBe('Use `code` and "quotes" inside');
	});
});
