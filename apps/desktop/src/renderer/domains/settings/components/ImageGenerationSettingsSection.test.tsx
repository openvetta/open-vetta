// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
	CustomImageModelsRequest,
	CustomImageModelsResult,
	CustomImageProviderInput,
	CustomImageProviderSummary,
} from "../../../../preload/api-types/media";
import { ImageGenerationSettingsSection } from "./ImageGenerationSettingsSection";
import { useImageGenerationSettingsModel } from "./useImageGenerationSettingsModel";

vi.mock("react-i18next", () => {
	const t = (key: string, values?: Record<string, unknown>): string =>
		[key.replace("agentSettings.imageGeneration.custom.", ""), ...Object.values(values ?? {})].join(" ");
	return { useTranslation: () => ({ t }) };
});
vi.mock("./recordSettingsUsage", () => ({ recordSettingsUsage: vi.fn() }));

function Harness(): JSX.Element {
	return <ImageGenerationSettingsSection model={useImageGenerationSettingsModel()} />;
}

/** 主进程的替身：保存后列表随之变化，并记下越过 IPC 的内容。 */
let stored: CustomImageProviderSummary[];
let saved: CustomImageProviderInput[];
let requests: CustomImageModelsRequest[];
let fetchResult: CustomImageModelsResult;

async function save(input: CustomImageProviderInput): Promise<void> {
	saved.push(input);
	const { apiKey: _apiKey, id = "new", ...service } = input;
	stored = [...stored.filter((item) => item.id !== id), { ...service, id, hasApiKey: true }];
}

async function fetchModels(request: CustomImageModelsRequest): Promise<CustomImageModelsResult> {
	requests.push(request);
	return fetchResult;
}

function type(label: string, value: string): void {
	fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });
}

function click(name: string | RegExp): void {
	fireEvent.click(screen.getByRole("button", { name }));
}

function fillService(): void {
	type("name", "Mine");
	type("baseUrl", "https://x.example/v1");
	fireEvent.change(screen.getByLabelText("apiKey", { selector: "input" }), { target: { value: "sk-1" } });
}

describe("ImageGenerationSettingsSection custom services", () => {
	beforeEach(() => {
		stored = [];
		saved = [];
		requests = [];
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: false,
			media: query,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
		}));
		(window as unknown as { vetta: unknown }).vetta = {
			config: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) },
			media: {
				listProviders: vi.fn(async () => []),
				customImageProviders: { list: vi.fn(async () => stored), save, remove: vi.fn(), fetchModels },
			},
			plugins: { onMediaProvidersChanged: vi.fn(() => () => undefined) },
		};
	});

	it("fetches the model list, adds the picked models at once and saves each one's capabilities", async () => {
		fetchResult = {
			ok: true,
			models: [{ id: "dall-e-3" }, { id: "gpt-4o" }, { id: "gpt-image-1" }, { id: "gpt-image-2" }],
		};
		render(<Harness />);
		fireEvent.click(await screen.findByRole("button", { name: "add" }));
		// 没有地址和 key 时没法请求。
		expect((screen.getByRole("button", { name: "fetchModels" }) as HTMLButtonElement).disabled).toBe(true);
		fillService();
		click("fetchModels");

		await screen.findByText("gpt-4o");
		expect(requests).toEqual([{ baseUrl: "https://x.example/v1", apiKey: "sk-1" }]);
		fireEvent.click(screen.getByRole("button", { name: /^dall-e-3/ }));
		fireEvent.change(screen.getByPlaceholderText("searchFetchedModels"), { target: { value: "image" } });
		click("selectAllFetchedModels");
		click("addSelectedModels 3");

		// 占位空行被替换，三个模型各占一行。
		const editable = await screen.findByRole("group", { name: "gpt-image-1", hidden: true });
		expect(screen.getAllByRole("textbox", { name: "model", hidden: true })).toHaveLength(3);
		fireEvent.click(within(editable).getByRole("button", { name: "supportsImageToImage", hidden: true }));
		fireEvent.click(screen.getByRole("button", { name: "save", hidden: true }));

		// 保存后表单收起，服务连同全部模型出现在列表里。
		await screen.findByText("dall-e-3 · gpt-image-1 · gpt-image-2");
		expect(saved).toEqual([{
			name: "Mine",
			baseUrl: "https://x.example/v1",
			models: [
				{ id: "dall-e-3", supportsTextToImage: true, supportsImageToImage: false },
				{ id: "gpt-image-1", supportsTextToImage: true, supportsImageToImage: true },
				{ id: "gpt-image-2", supportsTextToImage: true, supportsImageToImage: false },
			],
			apiKey: "sk-1",
		}]);
	});

	it("says why fetching failed and still lets the user type models by hand", async () => {
		fetchResult = { ok: false, reason: "not-supported", status: 404 };
		render(<Harness />);
		fireEvent.click(await screen.findByRole("button", { name: "add" }));
		fillService();
		click("fetchModels");
		await screen.findByText("fetchErrors.not-supported 404");
		click("cancel");

		fireEvent.click(screen.getByRole("button", { name: "addModel", hidden: true }));
		const [first, second] = screen.getAllByRole("textbox", { name: "model", hidden: true });
		fireEvent.change(first as HTMLElement, { target: { value: "m-1" } });
		fireEvent.change(second as HTMLElement, { target: { value: "m-1" } });
		fireEvent.click(screen.getByRole("button", { name: "save", hidden: true }));
		expect((await screen.findByRole("alert", { hidden: true })).textContent).toBe("errors.duplicateModel m-1");
		expect(saved).toEqual([]);

		fireEvent.change(second as HTMLElement, { target: { value: "m-2" } });
		fireEvent.click(screen.getByRole("button", { name: "save", hidden: true }));
		await screen.findByText("m-1 · m-2");
	});

	it("edits a saved service without retyping its key and marks models it already has", async () => {
		stored = [
			{
				id: "c1",
				name: "Mine",
				baseUrl: "https://x.example/v1",
				models: [
					{ id: "a", supportsTextToImage: true, supportsImageToImage: true },
					{ id: "b", supportsTextToImage: true, supportsImageToImage: false },
				],
				hasApiKey: true,
			},
		];
		fetchResult = { ok: true, models: [{ id: "a" }, { id: "c" }] };
		render(<Harness />);
		await screen.findByText("a · b");
		click("edit");
		click("fetchModels");
		await screen.findByText("alreadyAdded");
		expect(requests).toEqual([{ id: "c1", baseUrl: "https://x.example/v1" }]);
		click("selectAllFetchedModels");
		click("addSelectedModels 1");

		fireEvent.click(
			within(await screen.findByRole("group", { name: "b", hidden: true })).getByRole("button", {
				name: "removeModel",
				hidden: true,
			}),
		);
		fireEvent.click(screen.getByRole("button", { name: "save", hidden: true }));
		await screen.findByText("a · c");
		expect(saved).toEqual([
			{
				id: "c1",
				name: "Mine",
				baseUrl: "https://x.example/v1",
				models: [
					{ id: "a", supportsTextToImage: true, supportsImageToImage: true },
					{ id: "c", supportsTextToImage: true, supportsImageToImage: false },
				],
			},
		]);
	});
});
