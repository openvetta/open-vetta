// @vitest-environment jsdom

import {
	activeSessionAtom,
	inputValueAtom,
	promptSuggestionsAtom,
} from "@shared/store/atoms";
import { act, renderHook } from "@testing-library/react";
import { createStore, Provider, useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { inputPlaceholderVisibleAtom } from "../components/input-bar/editor/tokens/projectionAtoms";
import { useInlinePromptSuggestion } from "../components/input-bar/useInlinePromptSuggestion";
import { useSuggestionBubblesModel } from "./useSuggestionBubblesModel";

const RUNTIME = "runtime-1";

describe("useSuggestionBubblesModel", () => {
	it("lists every prediction and drops the Tab hint once the first one is filled in", () => {
		const store = createStore();
		store.set(activeSessionAtom, { runtimeId: RUNTIME, cwd: "/repo" } as never);
		store.set(promptSuggestionsAtom, { [RUNTIME]: ["Run the tests", "Open a PR"] });
		const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
		const { result } = renderHook(
			() => ({
				bubbles: useSuggestionBubblesModel(),
				input: useInlinePromptSuggestion({
					runtimeId: RUNTIME,
					hasSession: true,
					isStreaming: false,
					placeholderVisible: useAtomValue(inputPlaceholderVisibleAtom),
				}),
			}),
			{ wrapper },
		);
		expect(result.current.bubbles.suggestions).toEqual(["Run the tests", "Open a PR"]);
		expect(result.current.bubbles.tabHintVisible).toBe(true);

		act(() => {
			result.current.input.handleKeyDown(new KeyboardEvent("keydown", { key: "Tab" }));
		});
		expect(store.get(inputValueAtom)).toBe("Run the tests");
		expect(result.current.bubbles.suggestions).toEqual(["Run the tests", "Open a PR"]);
		expect(result.current.bubbles.tabHintVisible).toBe(false);
	});
});
