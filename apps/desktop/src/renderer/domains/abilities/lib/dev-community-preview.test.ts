// @vitest-environment jsdom

import type { OpenMarketplaceCatalog } from "@preload/api";
import { expect, it, vi } from "vitest";
import { installDevCommunityPreview, withDevCommunityPreview } from "./dev-community-preview";

it("fills only the community source, and restores the real catalog", () => {
	const snapshot = (sourceId: string, community: boolean) => ({
		sourceId,
		repository: "r",
		abilities: [],
		source: { community },
	});
	const catalog = {
		snapshots: [snapshot("official", false), snapshot("community", true)],
	} as unknown as OpenMarketplaceCatalog;
	const changed = vi.fn();
	const dispose = installDevCommunityPreview(changed);
	const preview = (window as unknown as { __previewCommunity: (on?: boolean | number) => string }).__previewCommunity;

	preview(300);
	const [official, community] = withDevCommunityPreview(catalog).snapshots;
	expect(official?.abilities).toEqual([]);
	expect(new Set(community?.abilities.map((ability) => ability.slug)).size).toBe(300);

	preview(false);
	expect(withDevCommunityPreview(catalog)).toBe(catalog);
	expect(changed).toHaveBeenCalledTimes(2);

	dispose();
	expect("__previewCommunity" in window).toBe(false);
});
