// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExecutionHistoryView, type ExecutionHistoryRecordView } from "./ExecutionHistoryView";

const labels = { empty: "No runs yet", refresh: "Refresh", title: "Run history" };

const RECORDS: ExecutionHistoryRecordView[] = [
	{
		durationLabel: "1s",
		error: undefined,
		id: "skip",
		hasSession: false,
		preview: "Pre-check failed · no open issues",
		startedAtLabel: "12/16 09:00",
		status: "skipped",
		statusLabel: "Skipped",
	},
	{
		durationLabel: "30s",
		error: "Pre-check timed out",
		id: "timeout",
		hasSession: false,
		preview: "Pre-check timed out · partial output",
		startedAtLabel: "12/16 09:05",
		status: "failed",
		statusLabel: "Failed",
	},
];

describe("ExecutionHistoryView", () => {
	let host: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
		host = document.createElement("div");
		document.body.append(host);
		root = createRoot(host);
	});

	afterEach(() => {
		act(() => root.unmount());
		host.remove();
	});

	it("shows the precheck skip reason, output summary, and full text in the preview title", () => {
		let opened = "";
		act(() =>
			root.render(
				<ExecutionHistoryView
					embedded={false}
					isLoading={false}
					labels={labels}
					records={RECORDS}
					onOpenRecord={(id) => {
						opened = id;
					}}
					onRefresh={() => {}}
				/>,
			),
		);

		const skipPreview = [...host.querySelectorAll("p")].find((node) =>
			node.textContent?.includes("Pre-check failed · no open issues"),
		);
		expect(skipPreview?.getAttribute("title")).toBe("Pre-check failed · no open issues");
		expect(skipPreview?.className).toContain("text-muted-foreground");
		const timeoutPreview = [...host.querySelectorAll("p")].find((node) =>
			node.textContent?.includes("Pre-check timed out · partial output"),
		);
		expect(timeoutPreview?.getAttribute("title")).toBe("Pre-check timed out · partial output");
		expect(timeoutPreview?.className).toContain("text-destructive");

		host.querySelectorAll(".group")[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		expect(opened).toBe("skip");
	});
});
