// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zhAbilities from "../../../../shared/i18n/locales/zh/abilities.json";
import zhCommon from "../../../../shared/i18n/locales/zh/common.json";
import zh from "../../../../shared/i18n/locales/zh/settings.json";
import { pageHeaderRightSlotAtom } from "@shared/store/atoms";
import { useAtomValue } from "jotai";
import { SwarmSettings } from "./SwarmSettings";

/** The global header's right slot, where the page's actions go; apart from the page, as in the app. */
function Header() {
	return <header>{useAtomValue(pageHeaderRightSlotAtom)}</header>;
}

function Page() {
	return (
		<>
			<Header />
			<SwarmSettings />
		</>
	);
}

/** 设置页自己的文案在 settings 里；从这里打开的技能舞台用 abilities: 前缀，保存与取消用 common: 前缀。 */
function lookup(key: string): string | undefined {
	const [namespace, path] = key.includes(":") ? key.split(":", 2) : ["settings", key];
	let node: unknown = namespace === "abilities" ? zhAbilities : namespace === "common" ? zhCommon : zh;
	for (const part of (path ?? "").split(".")) {
		if (typeof node !== "object" || node === null) return undefined;
		node = (node as Record<string, unknown>)[part];
	}
	return typeof node === "string" ? node : undefined;
}

vi.mock("react-i18next", () => {
	// 与真实 react-i18next 一样返回稳定的 t，避免读取 effect 随每次渲染重跑。
	const t = (key: string, options?: { defaultValue?: string } & Record<string, unknown>) =>
		(lookup(key) ?? options?.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
			options?.[name] === undefined ? match : String(options[name]),
		);
	return { useTranslation: () => ({ t }) };
});
const navigated = vi.hoisted(() => [] as unknown[]);
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => (target: unknown) => navigated.push(target) }));
vi.mock("./recordSettingsUsage", () => ({ recordSettingsUsage: () => undefined }));

/** The user's model catalog: two models of one provider. */
const modelOptions = vi.hoisted(() => {
	const base = { provider: "provider", supportsImage: false };
	const fast = { ...base, modelId: "fast", displayName: "Fast Model", key: "provider/fast" };
	const deep = { ...base, modelId: "deep", displayName: "Deep Model", key: "provider/deep" };
	return {
		options: [fast, deep],
		grouped: new Map([["provider", [fast, deep]]]),
		defaultKey: "provider/deep",
		iconFor: () => undefined,
		labelFor: () => "Provider",
	};
});
vi.mock("@shared/store/model-catalog", () => ({ modelCatalog: { revalidate: async () => undefined } }));
vi.mock("@shared/components/ModelSelect/useModelOptions", () => ({ useModelOptions: () => modelOptions }));

class ResizeObserverStub {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}

beforeEach(() => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	HTMLElement.prototype.scrollIntoView = () => undefined;
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

/** 外部 config API 的内存替身：记下每次保存的补丁。swarm 缺省表示配置里没写过这个开关。 */
function installConfig(initial: { swarm?: boolean; workerDefaultModel?: string } = {}) {
	const saved: Record<string, unknown>[] = [];
	const createdSkills: unknown[] = [];
	(window as unknown as { vetta: unknown }).vetta = {
		config: {
			get: async () => ({
				...(initial.swarm === undefined ? {} : { experimental: { swarm: initial.swarm } }),
				...(initial.workerDefaultModel ? { swarm: { workerDefaultModel: initial.workerDefaultModel } } : {}),
			}),
			set: async (patch: Record<string, unknown>) => {
				saved.push(patch);
			},
		},
		skills: {
			createSwarm: async (input: unknown) => {
				createdSkills.push(input);
			},
		},
	};
	return { saved, createdSkills };
}

describe("蜂巢模式设置页", () => {
	it("开关关闭时只有开关一行；打开后展示上限、危险参数与沙箱可读路径，上限按字段保存", async () => {
		const { saved } = installConfig({ swarm: false });
		render(<Page />);

		const swarmSwitch = await screen.findByRole("switch", { name: "开启蜂巢模式" });
		await waitFor(() => expect(swarmSwitch.getAttribute("aria-checked")).toBe("false"));
		expect(screen.queryByText(/实验/)).toBeNull();
		expect(screen.queryByRole("textbox", { name: "同时工作上限" })).toBeNull();
		expect(screen.queryByRole("button", { name: "工蜂默认模型" })).toBeNull();
		expect(screen.queryByText("危险参数")).toBeNull();
		expect(screen.queryByText("沙箱内可读")).toBeNull();
		await waitFor(() => expect(screen.queryByRole("button", { name: "新建蜂巢" })).toBeNull());

		await userEvent.click(swarmSwitch);
		expect(saved).toContainEqual({ experimental: { swarm: true } });

		expect(screen.getByRole("button", { name: "工蜂默认模型" }).textContent).toContain("跟随蜂后");
		const active = screen.getByRole("textbox", { name: "同时工作上限" }) as HTMLInputElement;
		expect(active.value).toBe("5");
		expect((screen.getByRole("textbox", { name: "单个蜂群工蜂总数" }) as HTMLInputElement).value).toBe("16");
		expect(screen.getByText("--dangerously-skip-permissions")).toBeTruthy();
		expect(screen.getByText("--yolo")).toBeTruthy();

		await userEvent.click(screen.getAllByRole("button", { name: "增加" })[0] as HTMLElement);
		expect(saved).toContainEqual({ swarm: { maxActiveWorkers: 6 } });
	});

	it("危险参数在列表里就地添加、修改、删除，内置的两个不能动", async () => {
		const { saved } = installConfig({ swarm: true });
		const user = userEvent.setup();
		const builtin = ["--dangerously-skip-permissions", "--yolo"];
		render(<Page />);
		const list = await screen.findByRole("list", { name: "危险参数" });
		const rows = () => within(list).getAllByRole("listitem");
		const add = screen.getByRole("button", { name: "添加危险参数" });
		expect(rows().map((row) => row.textContent)).toEqual(builtin.map((flag) => `${flag}内置`));
		expect(within(list).queryAllByRole("button")).toHaveLength(0);

		await user.click(add);
		expect(document.activeElement).toBe(within(list).getByRole("textbox", { name: "添加危险参数" }));
		await user.keyboard("--force{Enter}");
		expect(saved.at(-1)).toEqual({ swarm: { dangerousCommandFlags: [...builtin, "--force"] } });
		expect(within(list).queryByRole("textbox")).toBeNull();

		// 焦点回到「添加」，回车即可接着加下一项。
		await waitFor(() => expect(document.activeElement).toBe(add));
		await user.keyboard("{Enter}");
		await user.keyboard("--no-verify{Enter}");
		expect(saved.at(-1)).toEqual({ swarm: { dangerousCommandFlags: [...builtin, "--force", "--no-verify"] } });

		await user.click(within(list).getByRole("button", { name: "修改 --force" }));
		const editor = within(list).getByRole("textbox", { name: "修改 --force" }) as HTMLInputElement;
		expect(editor.value).toBe("--force");
		await user.clear(editor);
		await user.type(editor, "-f");
		await user.click(within(list).getByRole("button", { name: "保存" }));
		expect(saved.at(-1)).toEqual({ swarm: { dangerousCommandFlags: [...builtin, "-f", "--no-verify"] } });

		await user.click(within(list).getByRole("button", { name: "删除 -f" }));
		expect(saved.at(-1)).toEqual({ swarm: { dangerousCommandFlags: [...builtin, "--no-verify"] } });
		expect(rows()).toHaveLength(3);
	});

	it("危险参数填错时说明原因并保留输入，Esc 取消后什么都不保存", async () => {
		const { saved } = installConfig({ swarm: true });
		const user = userEvent.setup();
		render(<Page />);

		await user.click(await screen.findByRole("button", { name: "添加危险参数" }));
		const input = screen.getByRole("textbox", { name: "添加危险参数" }) as HTMLInputElement;
		await user.type(input, "--yolo{Enter}");
		expect(screen.getByRole("alert").textContent).toBe("列表里已经有这一项了。");
		expect(input.value).toBe("--yolo");

		await user.type(input, " now");
		expect(screen.queryByRole("alert")).toBeNull();
		await user.keyboard("{Enter}");
		expect(screen.getByRole("alert").textContent).toContain("不能有空格");

		await user.keyboard("{Escape}");
		expect(screen.queryByRole("textbox", { name: "添加危险参数" })).toBeNull();
		expect(saved).toEqual([]);
	});

	it("沙箱内可读路径用同一种列表，不是绝对路径时不保存", async () => {
		const { saved } = installConfig({ swarm: true });
		const user = userEvent.setup();
		render(<Page />);

		await user.click(await screen.findByRole("button", { name: "添加沙箱内可读路径" }));
		const input = screen.getByRole("textbox", { name: "添加沙箱内可读路径" });
		await user.type(input, "tool{Enter}");
		expect(screen.getByRole("alert").textContent).toContain("绝对路径");
		expect(saved).toEqual([]);

		await user.clear(input);
		await user.type(input, "~/.config/tool{Enter}");
		expect(saved.at(-1)).toEqual({ swarm: { sandboxReadOnlyPaths: ["~/.config/tool"] } });
		await user.click(screen.getByRole("button", { name: "删除 ~/.config/tool" }));
		expect(saved.at(-1)).toEqual({ swarm: { sandboxReadOnlyPaths: [] } });
	});

	it("开关关着时顶部也有横幅，窗口失焦时动效暂停、回到前台后继续", async () => {
		installConfig({ swarm: false });
		const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
		const { container } = render(<Page />);
		const swarmSwitch = await screen.findByRole("switch", { name: "开启蜂巢模式" });
		await waitFor(() => expect(swarmSwitch.getAttribute("aria-checked")).toBe("false"));

		expect(container.querySelectorAll(".pixel-bee--worker")).toHaveLength(4);
		expect(container.querySelector(".swarm-motion-paused")).toBeNull();

		hasFocus.mockReturnValue(false);
		fireEvent.blur(window);
		expect(container.querySelector(".swarm-motion-paused")).not.toBeNull();

		hasFocus.mockReturnValue(true);
		fireEvent.focus(window);
		expect(container.querySelector(".swarm-motion-paused")).toBeNull();
		hasFocus.mockRestore();
	});

	it("开启后可以直接新建蜂巢技能，也可以跳到能力页管理", async () => {
		const { createdSkills } = installConfig({ swarm: true });
		const user = userEvent.setup();
		render(<Page />);

		await user.click(await screen.findByRole("button", { name: "管理蜂巢" }));
		expect(navigated).toContainEqual({ to: "/abilities" });

		await user.click(screen.getByRole("button", { name: "新建蜂巢" }));
		const stage = screen.getByRole("dialog");
		await user.type(within(stage).getByPlaceholderText("my-swarm"), "parallel-research");
		await user.type(within(stage).getByPlaceholderText("一句话说明这套打法做什么"), "并行调研");
		await user.type(within(stage).getByRole("textbox", { name: "正文（Markdown）" }), "拆成几个问题。");
		await user.click(within(stage).getByRole("button", { name: "保存" }));

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(createdSkills).toEqual([
			{ name: "parallel-research", description: "并行调研", color: 0, body: "拆成几个问题。" },
		]);
	});

	it("配置里没写过开关时按默认开启显示，与新会话的实际行为一致", async () => {
		installConfig();
		render(<Page />);

		const swarmSwitch = await screen.findByRole("switch", { name: "开启蜂巢模式" });
		await waitFor(() => expect(swarmSwitch.getAttribute("aria-checked")).toBe("true"));
		expect(screen.getByRole("textbox", { name: "同时工作上限" })).toBeTruthy();
	});

	it("已打开时直接展示全部设置，关掉后收起", async () => {
		const { saved } = installConfig({ swarm: true });
		render(<Page />);

		const swarmSwitch = await screen.findByRole("switch", { name: "开启蜂巢模式" });
		await waitFor(() => expect(swarmSwitch.getAttribute("aria-checked")).toBe("true"));
		expect(screen.getByRole("textbox", { name: "同时工作上限" })).toBeTruthy();

		await userEvent.click(swarmSwitch);
		expect(saved).toContainEqual({ experimental: { swarm: false } });
		expect(screen.queryByRole("textbox", { name: "同时工作上限" })).toBeNull();
	});

	it("选了默认模型就写入设置，换回「跟随蜂后」则清除", async () => {
		const { saved } = installConfig({ swarm: true });
		const user = userEvent.setup();
		render(<Page />);
		const trigger = await screen.findByRole("button", { name: "工蜂默认模型" });

		await user.click(trigger);
		await user.click(await screen.findByRole("menuitem", { name: /Fast Model/ }));
		expect(saved.at(-1)).toEqual({ swarm: { workerDefaultModel: "provider/fast" } });
		await waitFor(() => expect(trigger.textContent).toContain("Fast Model"));
		expect(screen.queryByText(/已不可用/)).toBeNull();

		await user.click(trigger);
		await user.click(await screen.findByRole("menuitem", { name: /跟随蜂后/ }));
		expect(saved.at(-1)).toEqual({ swarm: { workerDefaultModel: null } });
		await waitFor(() => expect(trigger.textContent).toContain("跟随蜂后"));
	});

	it("默认模型已不在模型列表里时提示工蜂会改用蜂后的模型", async () => {
		installConfig({ swarm: true, workerDefaultModel: "gone/removed-model" });
		render(<Page />);

		expect(await screen.findByText(/这个模型已不可用.*工蜂会改用蜂后的模型/)).toBeTruthy();
		expect(screen.getByRole("button", { name: "工蜂默认模型" }).textContent).toContain("removed-model");
	});
});
