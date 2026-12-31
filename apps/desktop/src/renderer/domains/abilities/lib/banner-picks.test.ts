import { expect, it } from "vitest";
import { MAX_BANNER_ITEMS, pickBannerItems } from "./banner-picks";

const items = Array.from({ length: 20 }, (_, index) => ({ id: `plugin:${index}` }));

it("keeps the same picks when the catalog is refreshed or reordered", () => {
	const picks = pickBannerItems(items, "seed");
	expect(picks).toHaveLength(MAX_BANNER_ITEMS);
	expect(pickBannerItems([...items].reverse(), "seed")).toEqual(picks);
});

it("offers a different set for a different visit", () => {
	const sets = new Set(
		["a", "b", "c", "d"].map((seed) =>
			pickBannerItems(items, seed)
				.map(({ id }) => id)
				.join(),
		),
	);
	expect(sets.size).toBeGreaterThan(1);
});
