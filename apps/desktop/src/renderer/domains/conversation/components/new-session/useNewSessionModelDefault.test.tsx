// @vitest-environment jsdom
import { localModelsConfigAtom } from "@shared/store/model-catalog-atoms";
import { activeSessionAtom, SELECTED_MODEL_STORAGE_KEY, selectedModelAtom } from "@shared/store/atoms";
import { dismissToast, toastsAtom } from "@shared/store/toast-atoms";
import { act, renderHook } from "@testing-library/react";
import { createStore, getDefaultStore, Provider } from "jotai";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNewSessionModelDefault } from "./useNewSessionModelDefault";

vi.mock("@shared/store/atoms", async () => {
	const { atom } = await import("jotai");
	return {
		activeSessionAtom: atom(null),
		selectedModelAtom: atom<string | null>(null),
		SELECTED_MODEL_STORAGE_KEY: "vetta-selected-model",
	};
});
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const models = {
	providers: { local: { models: [{ id: "first" }, { id: "second" }] } },
};

function renderNewSession() {
	const store = createStore();
	const Wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;
	const { unmount } = renderHook(() => useNewSessionModelDefault(true), { wrapper: Wrapper });
	return { store, unmount };
}

beforeEach(() => {
	localStorage.clear();
});

afterEach(() => {
	for (const toast of getDefaultStore().get(toastsAtom)) dismissToast(toast.id);
});

describe("new session model initialization", () => {
	it("uses the fixed model after the catalog loads and leaves a later composer choice alone", () => {
		localStorage.setItem(SELECTED_MODEL_STORAGE_KEY, "local/second");
		const { store } = renderNewSession();
		act(() => store.set(localModelsConfigAtom, { ...models, defaultModel: "local/first" }));
		expect(store.get(selectedModelAtom)).toBe("local/first");
		act(() => store.set(selectedModelAtom, "local/second"));
		act(() => store.set(localModelsConfigAtom, { ...models, defaultModel: "local/first" }));
		expect(store.get(selectedModelAtom)).toBe("local/second");
		expect(localStorage.getItem(SELECTED_MODEL_STORAGE_KEY)).toBe("local/second");
	});

	it("resolves a fallback when the remembered model was removed and shows the reason", () => {
		localStorage.setItem(SELECTED_MODEL_STORAGE_KEY, "old/gone");
		const { store } = renderNewSession();
		act(() => store.set(localModelsConfigAtom, models));
		expect(store.get(selectedModelAtom)).toBe("local/first");
		expect(getDefaultStore().get(toastsAtom)).toMatchObject([{ variant: "info", message: "defaultModelSection.fallback" }]);
	});
});
