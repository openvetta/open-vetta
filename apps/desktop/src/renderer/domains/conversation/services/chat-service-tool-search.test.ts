import { describe, expect, it } from "vitest";
import { extractToolUiDetails } from "./chat-service";

describe("tool disclosure details", () => {
	it("carries the loaded tools from a tool_search result into the card details", () => {
		expect(
			extractToolUiDetails(undefined, {
				query: "chart",
				activated: [{ name: "render_chart", summary: "Render a chart" }],
				alreadyActive: [],
				totalDeferred: 3,
			}),
		).toEqual({
			toolSearch: {
				kind: "loaded",
				query: "chart",
				activated: [{ name: "render_chart", summary: "Render a chart" }],
				alreadyActive: [],
			},
		});
	});

	it("carries the not-loaded stub marker for any tool", () => {
		expect(
			extractToolUiDetails({ details: { kind: "tool_not_loaded", toolName: "generate_image" } }, undefined),
		).toEqual({
			toolSearch: { kind: "not_loaded", toolName: "generate_image" },
		});
	});
});
