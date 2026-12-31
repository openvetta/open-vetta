import { expect, it } from "vitest";
import { bannerRows } from "./banner-picks";

const items = Array.from({ length: 20 }, (_, index) => ({ id: `plugin:${index}`, icon: "icon.png" }));
const ids = (rows: { id: string }[][]) => rows.flat().map(({ id }) => id);

it("fills equal rows without repeating an ability", () => {
	const rows = bannerRows(items, "seed");
	expect(rows.map((row) => row.length)).toEqual([6, 6, 6]);
	expect(new Set(ids(rows)).size).toBe(18);
});

it("keeps every icon in place when the catalog is refreshed or reordered", () => {
	expect(bannerRows([...items].reverse(), "seed")).toEqual(bannerRows(items, "seed"));
});

it("leaves out abilities that would only show the default icon", () => {
	const rows = bannerRows([...items.slice(0, 3), { id: "mcp:plain" }], "seed");
	expect(ids(rows).sort()).toEqual(["plugin:0", "plugin:1", "plugin:2"]);
	expect(bannerRows([{ id: "mcp:plain" }], "seed")).toEqual([]);
});
