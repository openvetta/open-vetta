// @vitest-environment jsdom

import type { OpenMarketplaceCatalog } from "@preload/api";
import { expect, it } from "vitest";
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
	let shown = catalog;
	const dispose = installDevCommunityPreview(() => {
		shown = withDevCommunityPreview(catalog);
	});
	const preview = (window as unknown as { __previewCommunity: (on?: boolean | number) => string }).__previewCommunity;

	preview(300);
	const [official, community] = shown.snapshots;
	expect(official?.abilities).toEqual([]);
	expect(new Set(community?.abilities.map((ability) => ability.slug)).size).toBe(300);

	preview(false);
	expect(shown).toBe(catalog);

	dispose();
	expect("__previewCommunity" in window).toBe(false);
});
