// @vitest-environment jsdom
import type { ModelsConfigData } from "@preload/api";
import { act, renderHook, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { describe, expect, it, vi } from "vitest";
import { suggestDuplicateName, useModelsSettingsModel } from "./useModelsSettingsModel";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("./recordSettingsUsage", () => ({ recordSettingsUsage: vi.fn() }));
vi.mock("@shared/store/toast-atoms", () => ({ showToast: vi.fn() }));
vi.mock("@shared/store/model-catalog", async () => {
	const { atom } = await import("jotai");
	return {
		localModelsConfigAtom: atom({
			providers: { local: { baseUrl: "http://localhost:11434/v1", models: [{ id: "qwen3" }] } },
		}),
		modelCatalog: { revalidate: vi.fn(async () => undefined) },
	};
});

const FETCHED = [
	{ id: "qwen3", contextWindow: 32768 },
	{ id: "llama3", reasoning: true, reasoningLevels: ["low", "high", "max"] },
	{ id: "gemma3", vision: true, contextWindow: 65536, maxTokens: 4096 },
];

function mockModelsApi(overrides: { fetchProviderModels?: unknown; probe?: unknown } = {}): { set: ReturnType<typeof vi.fn> } {
	const set = vi.fn(async () => undefined);
	(window as unknown as { vetta: unknown }).vetta = {
		models: {
			set,
			fetchProviderModels: overrides.fetchProviderModels ?? vi.fn(async () => ({ models: FETCHED })),
			probe: overrides.probe ?? vi.fn(async () => ({ ok: true, message: "provider 可达（本地）" })),
		},
	};
	return { set };
}

describe("useModelsSettingsModel fetched models", () => {
	it("opens the drawer while loading, then fills the candidates", async () => {
		let resolveFetch: ((value: { models: typeof FETCHED }) => void) | undefined;
		const fetchProviderModels = vi.fn(
			() =>
				new Promise<{ models: typeof FETCHED }>((resolve) => {
					resolveFetch = resolve;
				}),
		);
		mockModelsApi({ fetchProviderModels });

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => result.current.onStartFetchProviderModels("local"));

		// 先出现抽屉与加载态，接口返回后才填候选。
		expect(result.current.fetchedModels).toMatchObject({ provider: "local", status: "loading", models: [] });
		expect(result.current.fetchingModelsFor).toBe("local");

		// 抽屉挂上加载态后，请求要等一次绘制屏障才真正发出。
		await waitFor(() => expect(fetchProviderModels).toHaveBeenCalledTimes(1));
		await act(async () => resolveFetch?.({ models: FETCHED }));

		expect(result.current.fetchedModels?.status).toBe("ready");
		expect(result.current.fetchedModels?.models.map((model) => model.id)).toEqual(["qwen3", "llama3", "gemma3"]);
		expect(result.current.fetchingModelsFor).toBeNull();
	});

	it("surfaces a fetch failure and can retry", async () => {
		const fetchProviderModels = vi
			.fn()
			.mockResolvedValueOnce({ models: [], error: "接口返回 500" })
			.mockResolvedValueOnce({ models: FETCHED });
		mockModelsApi({ fetchProviderModels });

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => result.current.onStartFetchProviderModels("local"));
		await waitFor(() => expect(result.current.fetchedModels?.status).toBe("error"));
		expect(result.current.fetchedModels?.error).toBe("接口返回 500");

		act(() => result.current.onRetryFetchProviderModels());
		expect(result.current.fetchedModels?.status).toBe("loading");
		await waitFor(() => expect(result.current.fetchedModels?.status).toBe("ready"));
		expect(result.current.fetchedModels?.error).toBeUndefined();
	});

	it("starts with nothing selected, and scopes select all / deselect all to the search results", async () => {
		mockModelsApi();

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => result.current.onStartFetchProviderModels("local"));
		await waitFor(() => expect(result.current.fetchedModels?.status).toBe("ready"));
		expect(result.current.fetchedModels?.selected).toEqual([]);

		act(() => result.current.onFetchedModelsSearchChange("llama"));
		act(() => result.current.onSelectAllFetchedModels());
		// 已添加的 qwen3 不计入，全选只作用于当前筛选可见的模型。
		expect(result.current.fetchedModels?.selected).toEqual(["llama3"]);

		// 清空搜索后被筛掉的勾选保留下来。
		act(() => result.current.onToggleFetchedModel("gemma3"));
		act(() => result.current.onFetchedModelsSearchChange("llama"));
		act(() => result.current.onDeselectAllFetchedModels());
		expect(result.current.fetchedModels?.selected).toEqual(["gemma3"]);

		act(() => result.current.onSelectAllFetchedModels());
		expect(result.current.fetchedModels?.selected).toEqual(["gemma3", "llama3"]);
	});

	it("tests one candidate's connectivity", async () => {
		const probe = vi.fn(async () => ({ ok: false, error: "provider 不可达：目标地址" }));
		mockModelsApi({ probe });

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => result.current.onStartFetchProviderModels("local"));
		await waitFor(() => expect(result.current.fetchedModels?.status).toBe("ready"));

		act(() => result.current.onTestFetchedModel("llama3"));
		await waitFor(() => expect(result.current.fetchedModels?.tests.llama3?.status).toBe("fail"));
		expect(probe).toHaveBeenCalledWith({ provider: "local", model: "llama3" });
		expect(result.current.fetchedModels?.tests.gemma3).toBeUndefined();
	});

	it("adds the selected candidates to the provider", async () => {
		const { set } = mockModelsApi();

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => result.current.onStartFetchProviderModels("local"));
		await waitFor(() => expect(result.current.fetchedModels?.status).toBe("ready"));

		act(() => result.current.onToggleFetchedModel("llama3"));
		act(() => result.current.onToggleFetchedModel("gemma3"));
		await act(() => result.current.onApplyFetchedModels("local"));

		// 接口给的参数随模型一起落盘；已添加的 qwen3 不被重写。
		expect(set).toHaveBeenCalledWith({
			providers: {
				local: {
					baseUrl: "http://localhost:11434/v1",
					models: [
						{ id: "qwen3" },
						{ id: "llama3", reasoning: true, reasoningLevels: ["low", "high", "max"], input: ["text"] },
						{ id: "gemma3", input: ["text", "image"], contextWindow: 65536, maxTokens: 4096 },
					],
				},
			},
		});
		expect(result.current.fetchedModels).toBeNull();
	});
});

describe("useModelsSettingsModel default model references", () => {
	const originalConfig = {
		providers: { local: { baseUrl: "http://localhost:11434/v1", models: [{ id: "qwen3" }] } },
	};
	const baseConfig = {
		providers: {
			local: { baseUrl: "http://localhost:11434/v1", models: [{ id: "qwen3" }, { id: "second" }] },
		},
	};

	it("rewrites a fixed default model's provider prefix when its provider is renamed", async () => {
		const { localModelsConfigAtom } = await import("@shared/store/model-catalog");
		const store = getDefaultStore();
		store.set(localModelsConfigAtom, {
			defaultModel: "local/qwen3",
			providers: { local: { baseUrl: "http://localhost:11434/v1", models: [{ id: "qwen3" }] } },
		});
		(window as unknown as { vetta: unknown }).vetta = {
			models: {
				set: vi.fn(async (next: ModelsConfigData) => {
					store.set(localModelsConfigAtom, next);
				}),
				fetchProviderModels: vi.fn(async () => ({ models: FETCHED })),
				probe: vi.fn(async () => ({ ok: true })),
			},
		};
		try {
			const { result } = renderHook(() => useModelsSettingsModel());
			act(() => result.current.onStartEditProvider("local"));
			act(() => result.current.setProviderForm((previous) => ({ ...previous, name: "renamed" })));
			await act(() => result.current.onUpdateProvider("local"));

			expect(result.current.config?.defaultModel).toBe("renamed/qwen3");
			expect(result.current.config?.providers).toMatchObject({ renamed: { models: [{ id: "qwen3" }] } });
		} finally {
			store.set(localModelsConfigAtom, originalConfig);
		}
	});

	it("returns to follow-session without overwriting the recently used model", async () => {
		const { localModelsConfigAtom } = await import("@shared/store/model-catalog");
		const { SELECTED_MODEL_STORAGE_KEY } = await import("@shared/store/atoms");
		const store = getDefaultStore();
		store.set(localModelsConfigAtom, baseConfig);
		localStorage.setItem(SELECTED_MODEL_STORAGE_KEY, "local/second");
		const set = vi.fn(async (next: ModelsConfigData) => {
			store.set(localModelsConfigAtom, next);
		});
		(window as unknown as { vetta: unknown }).vetta = {
			models: {
				set,
				fetchProviderModels: vi.fn(async () => ({ models: FETCHED })),
				probe: vi.fn(async () => ({ ok: true })),
			},
		};
		try {
			const { result } = renderHook(() => useModelsSettingsModel());
			await act(async () => {
				await result.current.onChangeDefaultModel("local/qwen3");
			});
			expect(localStorage.getItem(SELECTED_MODEL_STORAGE_KEY)).toBe("local/second");
			await waitFor(() => expect(result.current.config?.defaultModel).toBe("local/qwen3"));
			await act(async () => {
				await result.current.onChangeDefaultModel(null);
			});
			expect(result.current.config?.defaultModel).toBeUndefined();
			expect(localStorage.getItem(SELECTED_MODEL_STORAGE_KEY)).toBe("local/second");
		} finally {
			store.set(localModelsConfigAtom, originalConfig);
			localStorage.removeItem(SELECTED_MODEL_STORAGE_KEY);
		}
	});
});

describe("useModelsSettingsModel clear provider models", () => {
	it("clears the provider's models and drops its default model", async () => {
		const { set } = mockModelsApi();

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => result.current.onClearProviderModels("local"));

		await waitFor(() => expect(set).toHaveBeenCalledTimes(1));
		expect(set).toHaveBeenCalledWith({
			providers: { local: { baseUrl: "http://localhost:11434/v1", models: [] } },
		});
	});

	it("does nothing when the provider has no models", () => {
		mockModelsApi();

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => result.current.onClearProviderModels("empty"));

		// 没有模型可清时不应发起保存。
		expect(window.vetta.models.set).not.toHaveBeenCalled();
	});
});

describe("useModelsSettingsModel form sanitization and diagnostics", () => {
	it("strips empty reasoning levels and drops stale defaultReasoningLevel when saving a model", async () => {
		let persisted: unknown;
		(window as unknown as { vetta: unknown }).vetta = {
			models: {
				set: async (next: unknown) => {
					persisted = next;
				},
				fetchProviderModels: vi.fn(async () => ({ models: FETCHED })),
				probe: vi.fn(async () => ({ ok: true })),
			},
		};

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => result.current.onStartAddModel("local"));
		act(() =>
			result.current.setModelForm({
				id: "deepseek-v4.1-flash-1017",
				name: "",
				api: "",
				reasoning: true,
				reasoningLevels: [" max ", "", "   ", "max"],
				defaultReasoningLevel: "nonexistent",
				input: ["text", "image"],
				contextWindow: "1048576",
				maxTokens: "",
			}),
		);
		await act(() => result.current.onAddModel("local"));

		expect(persisted).toEqual({
			providers: {
				local: {
					baseUrl: "http://localhost:11434/v1",
					models: [
						{ id: "qwen3" },
						{
							id: "deepseek-v4.1-flash-1017",
							reasoning: true,
							reasoningLevels: ["max"],
							input: ["text", "image"],
							contextWindow: 1048576,
						},
					],
				},
			},
		});
	});

	it("omits reasoningLevels when all entries are blank", async () => {
		let persisted: unknown;
		(window as unknown as { vetta: unknown }).vetta = {
			models: {
				set: async (next: unknown) => {
					persisted = next;
				},
				fetchProviderModels: vi.fn(async () => ({ models: FETCHED })),
				probe: vi.fn(async () => ({ ok: true })),
			},
		};

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => result.current.onStartAddModel("local"));
		act(() =>
			result.current.setModelForm({
				id: "reasoner",
				name: "",
				api: "",
				reasoning: true,
				reasoningLevels: ["", "   "],
				defaultReasoningLevel: "",
				input: ["text"],
				contextWindow: "",
				maxTokens: "",
			}),
		);
		await act(() => result.current.onAddModel("local"));

		expect(persisted).toEqual({
			providers: {
				local: {
					baseUrl: "http://localhost:11434/v1",
					models: [{ id: "qwen3" }, { id: "reasoner", reasoning: true, input: ["text"] }],
				},
			},
		});
	});

	it("loads provider and file diagnostics from main and refreshes them after save", async () => {
		let snapshot = {
			availableModelCount: 0,
			configuredProviderCount: 1,
			enabledProviderCount: 1,
			issues: [{ scope: "provider" as const, provider: "local", message: "models/0/contextWindow: Expected number" }],
		};
		(window as unknown as { vetta: unknown }).vetta = {
			models: {
				set: async () => {
					snapshot = {
						availableModelCount: 1,
						configuredProviderCount: 1,
						enabledProviderCount: 1,
						issues: [],
					};
				},
				getDiagnostics: async () => snapshot,
				onChanged: () => () => undefined,
				fetchProviderModels: vi.fn(async () => ({ models: [] })),
				probe: vi.fn(async () => ({ ok: true })),
			},
		};

		const { result } = renderHook(() => useModelsSettingsModel());
		await waitFor(() =>
			expect(result.current.providerErrors).toEqual({
				local: "models/0/contextWindow: Expected number",
			}),
		);

		await act(() =>
			result.current.saveConfig({
				providers: {
					local: { baseUrl: "http://localhost:11434/v1", api: "openai-completions", models: [{ id: "qwen3" }] },
				},
			}),
		);
		await waitFor(() => expect(result.current.providerErrors).toEqual({}));
	});

	it("blocks adding or updating an Anthropic provider with a subscription token", async () => {
		const savedConfigs: unknown[] = [];
		const set = vi.fn(async (next: unknown) => {
			savedConfigs.push(next);
		});
		(window as unknown as { vetta: unknown }).vetta = {
			models: {
				set,
				fetchProviderModels: vi.fn(async () => ({ models: FETCHED })),
				probe: vi.fn(async () => ({ ok: true, message: "provider 可达（本地）" })),
			},
		};
		const { showToast } = await import("@shared/store/toast-atoms");
		const toasts: unknown[] = [];
		vi.mocked(showToast).mockImplementation((toast) => {
			toasts.push(toast);
			return "toast-id";
		});

		const { result } = renderHook(() => useModelsSettingsModel());
		act(() => {
			result.current.setProviderForm({
				name: "claude-sub",
				baseUrl: "https://api.anthropic.com",
				apiKey: "sk-ant-oat01-fake-token",
				api: "anthropic-messages",
				headers: "",
				authHeader: false,
			});
		});

		await act(async () => {
			await result.current.onAddProvider();
		});
		expect(savedConfigs).toEqual([]);
		expect(toasts).toEqual([{ variant: "error", message: "anthropicSubscriptionTokenUnsupported" }]);

		toasts.length = 0;
		await act(async () => {
			await result.current.onUpdateProvider("local");
		});
		expect(savedConfigs).toEqual([]);
		expect(toasts).toEqual([{ variant: "error", message: "anthropicSubscriptionTokenUnsupported" }]);
	});
});

/** 保存即写回本地配置，测试只看最终配置与用户看到的提示。 */
async function renderPersistedModel(initial: ModelsConfigData) {
	const { localModelsConfigAtom } = await import("@shared/store/model-catalog");
	const { showToast } = await import("@shared/store/toast-atoms");
	const store = getDefaultStore();
	store.set(localModelsConfigAtom, initial);
	const toasts: string[] = [];
	vi.mocked(showToast).mockImplementation((toast) => {
		toasts.push(String(toast.message));
		return "";
	});
	const { set } = mockModelsApi();
	set.mockImplementation(async (next: ModelsConfigData) => store.set(localModelsConfigAtom, next));
	return { set, toasts, ...renderHook(() => useModelsSettingsModel()) };
}

describe("useModelsSettingsModel provider name conflicts", () => {
	const initial: ModelsConfigData = {
		providers: {
			local: { baseUrl: "http://localhost:11434/v1", models: [{ id: "qwen3" }] },
			kimi: { source: "template", models: [{ id: "k2" }] },
		},
	};
	const setup = () => renderPersistedModel(initial);

	it.each(["local", " kimi "])("refuses to add a provider over the existing %j and keeps the form open", async (name) => {
		const { result, toasts } = await setup();
		act(() => result.current.onStartAddProvider());
		act(() => result.current.setProviderForm((previous) => ({ ...previous, name })));
		await act(() => result.current.onAddProvider());

		expect(result.current.config).toEqual(initial);
		expect(toasts).toEqual(["providerNameExists"]);
		expect(result.current.addingProvider).toBe(true);
		expect(result.current.providerForm.name).toBe(name);
	});

	it("refuses to rename a provider onto another one, but still saves under its own name", async () => {
		const { result } = await setup();
		act(() => result.current.onStartEditProvider("local"));
		act(() => result.current.setProviderForm((previous) => ({ ...previous, name: "kimi" })));
		await act(() => result.current.onUpdateProvider("local"));
		expect(result.current.config).toEqual(initial);
		expect(result.current.editingProvider).toBe("local");

		act(() => result.current.setProviderForm((previous) => ({ ...previous, name: "local", baseUrl: "http://localhost:1234/v1" })));
		await act(() => result.current.onUpdateProvider("local"));
		expect(result.current.config?.providers.local?.baseUrl).toBe("http://localhost:1234/v1");
		expect(result.current.editingProvider).toBeNull();
	});
});

describe("useModelsSettingsModel duplicate provider", () => {
	const source = {
		baseUrl: "https://relay.example/v1",
		api: "openai-responses",
		apiKey: "***",
		credentialRef: "relay-ref",
		headers: { "X-Group": "a" },
		useProxy: false,
		models: [{ id: "gpt-5", contextWindow: 1000 }],
	};

	async function setup(provider: ModelsConfigData["providers"][string] = source) {
		const hook = await renderPersistedModel({ defaultModel: "relay/gpt-5", providers: { relay: provider } });
		act(() => hook.result.current.onStartDuplicateProvider("relay"));
		return hook;
	}

	it("prefills the form and saves an independent copy that inherits the key", async () => {
		const { result } = await setup();
		expect(result.current.addingProvider).toBe(true);
		expect(result.current.providerForm).toEqual({
			name: "relay-duplicateNameSuffix",
			baseUrl: source.baseUrl,
			apiKey: "",
			api: "openai-responses",
			headers: "X-Group: a",
			authHeader: false,
		});

		act(() => result.current.setProviderForm((previous) => ({ ...previous, name: "relay-b" })));
		await act(() => result.current.onAddProvider());

		const saved = result.current.config as ModelsConfigData;
		expect(saved.defaultModel).toBe("relay/gpt-5");
		expect(saved.providers.relay).toEqual(source);
		expect(saved.providers["relay-b"]).toMatchObject({
			baseUrl: source.baseUrl,
			api: "openai-responses",
			headers: { "X-Group": "a" },
			useProxy: false,
			copyApiKeyFrom: "relay",
			models: source.models,
		});
		// 凭据引用不能共用，否则主进程会拒绝保存。
		expect(saved.providers["relay-b"]?.credentialRef).toBeUndefined();
		expect(result.current.addingProvider).toBe(false);
		expect(result.current.duplicatingProvider).toBeNull();
	});

	it("uses a newly entered key instead of the original one", async () => {
		const { result } = await setup();
		act(() => result.current.setProviderForm((previous) => ({ ...previous, apiKey: "sk-b" })));
		await act(() => result.current.onAddProvider());

		const copy = result.current.config?.providers["relay-duplicateNameSuffix"];
		expect(copy?.apiKey).toBe("sk-b");
		expect(copy).not.toHaveProperty("copyApiKeyFrom");
	});

	it("does not ask for a key when the original has none", async () => {
		const { result } = await setup({ api: "openai-completions", models: [] });
		await act(() => result.current.onAddProvider());
		expect(result.current.config?.providers["relay-duplicateNameSuffix"]).not.toHaveProperty(
			"copyApiKeyFrom",
		);
	});

	it("keeps the form open when the original key cannot be copied", async () => {
		const { result, set, toasts } = await setup();
		set.mockRejectedValueOnce(new Error("unavailable"));
		await act(() => result.current.onAddProvider());
		expect(toasts).toEqual(["duplicateProviderFailed"]);
		expect(result.current.duplicatingProvider).toBe("relay");
	});

	it("starts from a blank form again after cancelling a duplicate", async () => {
		const { result } = await setup();
		act(() => result.current.onCancelAddProvider());
		act(() => result.current.onStartAddProvider());
		act(() => result.current.setProviderForm((previous) => ({ ...previous, name: "fresh" })));
		await act(() => result.current.onAddProvider());
		const fresh = result.current.config?.providers.fresh;
		expect(fresh?.models).toEqual([]);
		expect(fresh).not.toHaveProperty("copyApiKeyFrom");
	});

	it("suggests a free name outside any plugin namespace", () => {
		expect(suggestDuplicateName("relay", "copy", ["relay"])).toBe("relay-copy");
		expect(suggestDuplicateName("relay", "copy", ["relay", "relay-copy", "relay-copy-2"])).toBe("relay-copy-3");
		expect(suggestDuplicateName("cli-proxy-api.responses", "copy", [])).toBe("cli-proxy-api-responses-copy");
	});
});

describe("useModelsSettingsModel providers named after a URL", () => {
	const name = "https://api.example.com/";
	const initial: ModelsConfigData = {
		defaultModel: `${name}/org/flash`,
		providers: { [name]: { baseUrl: "https://api.example.com/v1", models: [{ id: "org/flash" }] } },
	};

	it("moves the default model along when such a provider gets a plain name", async () => {
		const { result } = await renderPersistedModel(initial);
		act(() => result.current.onStartEditProvider(name));
		act(() => result.current.setProviderForm((previous) => ({ ...previous, name: "example" })));
		await act(() => result.current.onUpdateProvider(name));
		expect(Object.keys(result.current.config?.providers ?? {})).toEqual(["example"]);
		expect(result.current.config?.defaultModel).toBe("example/org/flash");
	});

	it("refuses a new name containing a slash, but still edits a provider that already has one", async () => {
		const { result, toasts } = await renderPersistedModel(initial);
		act(() => result.current.onStartAddProvider());
		act(() => result.current.setProviderForm((previous) => ({ ...previous, name: "https://other.example.com" })));
		await act(() => result.current.onAddProvider());
		expect(result.current.addingProvider).toBe(true);

		act(() => result.current.onStartEditProvider(name));
		act(() => result.current.setProviderForm((previous) => ({ ...previous, name: "https://renamed.example.com" })));
		await act(() => result.current.onUpdateProvider(name));
		expect(result.current.config).toEqual(initial);
		expect(toasts).toEqual(["providerNameHasSlash", "providerNameHasSlash"]);

		act(() => result.current.setProviderForm((previous) => ({ ...previous, name, baseUrl: "https://new.example.com/v1" })));
		await act(() => result.current.onUpdateProvider(name));
		expect(result.current.config?.providers[name]?.baseUrl).toBe("https://new.example.com/v1");
		expect(suggestDuplicateName(name, "copy", [])).not.toContain("/");
	});

	it("clears the default model when such a provider is deleted", async () => {
		const { result } = await renderPersistedModel(initial);
		await act(() => result.current.onDeleteProvider(name));
		expect(result.current.config?.defaultModel).toBeUndefined();
	});
});
