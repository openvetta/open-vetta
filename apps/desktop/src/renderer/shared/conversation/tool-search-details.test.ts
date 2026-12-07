import { describe, expect, it } from "vitest";
import { parseToolSearchDetails } from "./tool-search-details";

describe("parseToolSearchDetails", () => {
	it("reads the loaded tools from a tool_search result", () => {
		expect(
			parseToolSearchDetails({
				query: "select:vetd_create,vetd_status",
				activated: [
					{
						name: "vetd_create",
						summary: "Create a design",
						origin: { kind: "plugin", pluginId: "vetta-ui-design" },
					},
					{ name: "vetd_status", summary: "Read status" },
					{ summary: "dropped: no name" },
				],
				alreadyActive: ["render_chart", 3],
				totalDeferred: 12,
			}),
		).toEqual({
			kind: "loaded",
			query: "select:vetd_create,vetd_status",
			activated: [
				{ name: "vetd_create", summary: "Create a design" },
				{ name: "vetd_status", summary: "Read status" },
			],
			alreadyActive: ["render_chart"],
		});
	});

	it("keeps an empty match as loaded with nothing activated", () => {
		expect(parseToolSearchDetails({ query: "nothing", activated: [], alreadyActive: [], totalDeferred: 4 })).toEqual({
			kind: "loaded",
			query: "nothing",
			activated: [],
			alreadyActive: [],
		});
	});

	it("recognizes the not-loaded stub result", () => {
		expect(parseToolSearchDetails({ kind: "tool_not_loaded", toolName: "generate_image" })).toEqual({
			kind: "not_loaded",
			toolName: "generate_image",
		});
	});

	it("ignores unrelated or malformed details", () => {
		expect(parseToolSearchDetails({ diff: "x" })).toBeUndefined();
		expect(parseToolSearchDetails({ kind: "tool_not_loaded" })).toBeUndefined();
		expect(parseToolSearchDetails({ activated: "no", query: "q" })).toBeUndefined();
	});
});
