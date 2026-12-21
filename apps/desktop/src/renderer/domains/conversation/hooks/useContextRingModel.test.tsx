// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { contextUsageAtom } from "@shared/store/atoms";
import type { ContextCompositionReport } from "@vetta/runtime-core";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useDefaultContextRingModel } from "./useContextRingModel";

const contextRingModelCapture = vi.hoisted(() => ({
	buildDetails: vi.fn(() => null),
	t: (key: string) => key,
}));

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: contextRingModelCapture.t }),
}));

vi.mock("../services/context-ring-details", async (importOriginal) => ({
	...(await importOriginal<typeof import("../services/context-ring-details")>()),
	buildContextRingDetails: contextRingModelCapture.buildDetails,
}));

describe("useContextRingModel", () => {
	it("defers detail aggregation until requested and memoizes an unchanged composition", () => {
		const store = createStore();
		const composition: ContextCompositionReport = {
			version: 1,
			callId: "call-1",
			snapshotId: "snapshot-1",
			phase: "prepared",
			createdAt: 1,
			model: { provider: "test", modelId: "test-model", contextWindow: 100_000 },
			estimate: { tokens: 25_000, knownTokens: 25_000, coverage: "complete" },
			sections: [],
		};
		store.set(contextUsageAtom, { percent: 25, contextWindow: 100_000, composition });
		contextRingModelCapture.buildDetails.mockClear();
		const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;

		const { rerender } = renderHook(({ includeDetails }) => useDefaultContextRingModel(includeDetails), {
			initialProps: { includeDetails: false },
			wrapper,
		});

		expect(contextRingModelCapture.buildDetails).not.toHaveBeenCalled();

		act(() => store.set(contextUsageAtom, { percent: 30, contextWindow: 100_000, composition }));
		expect(contextRingModelCapture.buildDetails).not.toHaveBeenCalled();

		rerender({ includeDetails: true });
		expect(contextRingModelCapture.buildDetails).toHaveBeenCalledTimes(1);

		act(() => store.set(contextUsageAtom, { percent: 35, contextWindow: 100_000, composition }));
		expect(contextRingModelCapture.buildDetails).toHaveBeenCalledTimes(1);
	});

	it("uses provider-reported context tokens as the displayed percentage", () => {
		const store = createStore();
		store.set(contextUsageAtom, { percent: 10, contextTokens: 40_000, contextWindow: 100_000 });
		const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;

		const { result } = renderHook(() => useDefaultContextRingModel(false), { wrapper });

		expect(result.current?.percent).toBe(40);
		expect(result.current?.tooltip).toBe("contextRing.tooltip.usage");
	});

	it("builds the hover card: rounded percent with a bar, a decimal while small, and a warning near the limit", () => {
		const store = createStore();
		const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
		store.set(contextUsageAtom, { percent: null, contextTokens: 40_400, contextWindow: 100_000 });
		const { result } = renderHook(() => useDefaultContextRingModel(false), { wrapper });

		expect(result.current?.hint).toMatchObject({
			title: "contextRing.hint.title",
			value: "40%",
			detail: "contextRing.hint.used",
			action: "contextRing.hint.openDetails",
			critical: false,
		});
		expect(result.current?.hint.percent).toBeCloseTo(40.4);

		act(() => store.set(contextUsageAtom, { percent: null, contextTokens: 3_200, contextWindow: 100_000 }));
		expect(result.current?.hint.value).toBe("3.2%");

		act(() => store.set(contextUsageAtom, { percent: null, contextTokens: 95_000, contextWindow: 100_000 }));
		expect(result.current?.hint.critical).toBe(true);
	});

	it("drops the number and bar when usage is unknown or the context is being compacted", () => {
		const store = createStore();
		const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
		store.set(contextUsageAtom, { percent: null, contextWindow: 100_000 });
		const { result } = renderHook(() => useDefaultContextRingModel(false), { wrapper });

		expect(result.current?.hint).toEqual({
			title: "contextRing.hint.title",
			detail: "contextRing.hint.unknown",
			action: "contextRing.hint.openDetails",
		});
	});
});
