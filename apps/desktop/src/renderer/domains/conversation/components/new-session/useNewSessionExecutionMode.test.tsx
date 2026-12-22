// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { sessionExecutionModeAtom } from "@shared/store/atoms";
import { getDefaultStore } from "jotai";
import { expect, it } from "vitest";
import { useNewSessionExecutionMode } from "./useNewSessionExecutionMode";

it("starts from the default instead of the mode left by the previous session", async () => {
	(window as unknown as { vetta: unknown }).vetta = {
		config: { get: async () => ({ defaultExecutionMode: "sandbox" }) },
	};
	getDefaultStore().set(sessionExecutionModeAtom, "full-access");
	const { result } = renderHook(() => useNewSessionExecutionMode());
	await waitFor(() => expect(result.current).toBe("sandbox"));
});
