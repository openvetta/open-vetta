/**
 * 设计工具的可见性闸门。
 *
 * 回归的是一个具体故障：用户在自己的代码仓库里改前端页面，agent 每一轮结尾仍会
 * 调一次 vetd_notes（skill 的收尾自检把它带出来），而工作区里根本没有 .vetd，
 * 调用注定报错。工具表本身是这条防线的硬边界。
 */
import type { PluginContext, PluginFsFileRef } from "@vetta-org/plugin-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setCanvasController } from "../src/canvas/design-runtime";
import { resetDesignPresence, setDesignPresence } from "../src/vetd/design-presence";
import { DESIGN_ONLY_TOOLS, registerToolGate } from "../src/vetd/tool-gate";

interface Provider {
	id: string;
	handler: (context: { session: { cwd: string } }) => Promise<unknown>;
}

function ref(relPath: string): PluginFsFileRef {
	const name = relPath.split("/").pop() ?? relPath;
	return { name, path: `/proj/${relPath}`, relPath } as PluginFsFileRef;
}

function harness(files: PluginFsFileRef[]) {
	let listCalls = 0;
	const providers: Provider[] = [];
	const ctx = {
		fs: {
			listFilesRecursive: async () => {
				listCalls += 1;
				return files;
			},
		},
		agent: {
			registerSystemPromptProvider: (provider: Provider) => {
				providers.push(provider);
				return { dispose: () => {} };
			},
		},
	} as unknown as PluginContext;
	registerToolGate(ctx);
	return {
		provider: providers[0],
		listCalls: () => listCalls,
	};
}

async function run(provider: Provider, cwd = "/proj"): Promise<{ toolName: string; enabled: boolean }[]> {
	return (await provider.handler({ session: { cwd } })) as { toolName: string; enabled: boolean }[];
}

beforeEach(() => {
	resetDesignPresence();
	setCanvasController(null);
});

afterEach(() => {
	resetDesignPresence();
	setCanvasController(null);
});

describe("设计工具闸门", () => {
	it("纯代码仓库里关掉全部设计专用工具", async () => {
		const { provider } = harness([ref("src/pages/home.tsx"), ref("package.json")]);
		const effects = await run(provider);
		expect(effects.map((effect) => effect.toolName)).toEqual([...DESIGN_ONLY_TOOLS]);
		expect(effects.every((effect) => effect.enabled)).toBe(false);
		// 入口工具不能被关掉，否则没有设计的会话再也建不出设计。
		expect(effects.some((effect) => effect.toolName === "vetd_create")).toBe(false);
	});

	it("工作区里有设计稿就放行", async () => {
		const { provider } = harness([ref("src/pages/home.tsx"), ref("landing.vetd/design.json")]);
		const effects = await run(provider);
		expect(effects.every((effect) => effect.enabled)).toBe(true);
	});

	it("本项目的画布开着时不管工作区扫描结果都放行", async () => {
		const { provider, listCalls } = harness([ref("src/pages/home.tsx")]);
		setCanvasController({ cwd: "/proj" } as never);
		const effects = await run(provider);
		expect(effects.every((effect) => effect.enabled)).toBe(true);
		expect(listCalls()).toBe(0);
	});

	// 同时开着几个会话：别的项目里的画布不该让纯代码仓库的会话冒出设计工具。
	it("别的项目的画布开着时，这边仍按工作区扫描结果决定", async () => {
		const { provider } = harness([ref("src/pages/home.tsx")]);
		setCanvasController({ cwd: "/other-project" } as never);
		const effects = await run(provider);
		expect(effects.every((effect) => !effect.enabled)).toBe(true);
	});

	it("同一 cwd 只扫一次工作区", async () => {
		const { provider, listCalls } = harness([ref("src/pages/home.tsx")]);
		await run(provider);
		await run(provider);
		expect(listCalls()).toBe(1);
	});

	it("会话中途建出设计后下一轮就放行", async () => {
		const { provider } = harness([ref("src/pages/home.tsx")]);
		expect((await run(provider)).every((effect) => effect.enabled)).toBe(false);
		// vetd_create 落盘后喂进来的结论。
		setDesignPresence("/proj", true);
		expect((await run(provider)).every((effect) => effect.enabled)).toBe(true);
	});

	it("列举失败按没有设计处理", async () => {
		const providers: Provider[] = [];
		const ctx = {
			fs: {
				listFilesRecursive: async () => {
					throw new Error("denied");
				},
			},
			agent: {
				registerSystemPromptProvider: (provider: Provider) => {
					providers.push(provider);
					return { dispose: () => {} };
				},
			},
		} as unknown as PluginContext;
		registerToolGate(ctx);
		expect((await run(providers[0])).every((effect) => effect.enabled)).toBe(false);
	});

	it("设计语境里把八荣八耻注入系统提示，普通代码仓库里不注入（任何 agent 都生效）", async () => {
		const providers: Provider[] = [];
		const files = [ref("src/pages/home.tsx")];
		const ctx = {
			fs: { listFilesRecursive: async () => files },
			agent: {
				registerSystemPromptProvider: (provider: Provider) => {
					providers.push(provider);
					return { dispose: () => {} };
				},
			},
		} as unknown as PluginContext;
		registerToolGate(ctx);
		const principles = providers.find((provider) => provider.id === "vetd-core-principles");
		expect(principles).toBeDefined();
		expect(await run(principles as Provider)).toEqual([]);
		setDesignPresence("/proj", true);
		const [operation] = (await run(principles as Provider)) as unknown as { type: string; block: { id: string; content: string } }[];
		expect(operation.type).toBe("addBlock");
		// 插件只能改自己名下的块。
		expect(operation.block.id).toMatch(/^plugin\.vetta-ui-design\./);
		expect(operation.block.content).toContain("Core principles: the eight prides and shames");
		expect(operation.block.content).toMatch(/Only the user's words outrank them/);
		expect(operation.block.content).not.toContain("You are the visual design specialist");
	});

	it("远程 ssh:// 工作区缓存未就绪时不阻塞 3s 超时，后台扫完后下一次调用生效", async () => {
		let resolveScan!: (files: PluginFsFileRef[]) => void;
		let listCalls = 0;
		const providers: Provider[] = [];
		const ctx = {
			fs: {
				listFilesRecursive: () => {
					listCalls += 1;
					return new Promise<PluginFsFileRef[]>((resolve) => {
						resolveScan = resolve;
					});
				},
			},
			agent: {
				registerSystemPromptProvider: (provider: Provider) => {
					providers.push(provider);
					return { dispose: () => {} };
				},
			},
		} as unknown as PluginContext;
		registerToolGate(ctx);
		const gate = providers.find((provider) => provider.id === "vetd-tool-gate") as Provider;
		const principles = providers.find((provider) => provider.id === "vetd-core-principles") as Provider;
		const remoteCwd = "ssh://host-1/opt/vetta";

		// 远端 listFilesRecursive 尚未返回时，两个 provider 都立即完成而不挂起。
		const firstGate = await run(gate, remoteCwd);
		const firstPrinciples = await run(principles, remoteCwd);
		expect(firstGate.every((effect) => effect.enabled)).toBe(false);
		expect(firstPrinciples).toEqual([]);
		expect(listCalls).toBe(1);

		// 后台扫描完成后，后续调用立即命中缓存放行。
		resolveScan([
			{
				name: "design.json",
				path: `${remoteCwd}/app.vetd/design.json`,
				relPath: "app.vetd/design.json",
			} as PluginFsFileRef,
		]);
		await new Promise((resolve) => setTimeout(resolve, 0));

		const secondGate = await run(gate, remoteCwd);
		expect(secondGate.every((effect) => effect.enabled)).toBe(true);
		expect(listCalls).toBe(1);
	});
});

