// @vitest-environment jsdom

import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppIconId } from "@/shared/app-icon";

describe("useAppIconPreview", () => {
	beforeEach(() => {
		vi.resetModules();
	});

	it("returns the default icon preview synchronously without loading the full preview map", async () => {
		const { getCachedAppIconPreview, useAppIconPreview } = await import("./useAppIconPreview");
		const defaultPreview = getCachedAppIconPreview("default");

		const { result } = renderHook(() => useAppIconPreview("default"));
		expect(result.current).toBe(defaultPreview);
		expect(result.current).toContain("default.png");
	});

	it("lazily resolves non-default icon previews and reuses the cached map on subsequent switches", async () => {
		const { useAppIconPreview } = await import("./useAppIconPreview");

		const { result, rerender } = renderHook(({ iconId }: { iconId: AppIconId }) => useAppIconPreview(iconId), {
			initialProps: { iconId: "penguin" as AppIconId },
		});

		await waitFor(() => expect(result.current).toContain("penguin.png"));

		rerender({ iconId: "architect" });
		expect(result.current).toContain("architect.png");

		rerender({ iconId: "default" });
		expect(result.current).toContain("default.png");
	});
});
