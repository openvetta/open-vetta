// @vitest-environment jsdom

import { Dialog, DialogDescription, DialogTitle, DialogTrigger } from "@vetta-org/ui";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StageDialogContent } from "./StageDialogContent";

/** Uses the `@vetta-org/ui` Dialog parts, the same combination plugins are told to use. */
describe("StageDialogContent", () => {
	let root: Root;
	let host: HTMLDivElement;

	function openStage(closeLabel?: string): void {
		act(() =>
			root.render(
				<Dialog>
					<DialogTrigger>Open poster</DialogTrigger>
					<StageDialogContent closeLabel={closeLabel} artwork={<p>Poster</p>}>
						<DialogTitle>Share poster</DialogTitle>
						<DialogDescription>Save it as an image.</DialogDescription>
					</StageDialogContent>
				</Dialog>,
			),
		);
		act(() => host.querySelector("button")?.click());
	}

	const stage = () => document.querySelector<HTMLElement>('[role="dialog"]');
	const closeButton = () => stage()?.querySelector<HTMLButtonElement>('button[aria-label="Close poster"]') ?? null;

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

	it("opens from the ui Dialog trigger and closes with the labelled close button", () => {
		openStage("Close poster");
		expect(stage()?.textContent).toContain("Poster");
		expect(stage()?.textContent).toContain("Share poster");

		act(() => closeButton()?.click());
		expect(stage()).toBeNull();
	});

	it("puts toolbar entries left of the close button, in the given order", () => {
		const clicks: string[] = [];
		act(() =>
			root.render(
				<Dialog defaultOpen>
					<StageDialogContent
						closeLabel="Close poster"
						toolbar={[
							{ key: "settings", icon: "icon-[solar--settings-linear]", label: "Settings", onClick: () => clicks.push("settings") },
							{ key: "help", icon: "icon-[solar--question-circle-linear]", label: "Help", onClick: () => clicks.push("help") },
						]}
						artwork={<p>Poster</p>}
					>
						<DialogTitle>Share poster</DialogTitle>
						<DialogDescription>Save it as an image.</DialogDescription>
					</StageDialogContent>
				</Dialog>,
			),
		);
		const labels = [...(stage()?.querySelectorAll('button:not([aria-hidden="true"])') ?? [])].map((button) =>
			button.getAttribute("aria-label"),
		);
		expect(labels).toEqual(["Settings", "Help", "Close poster"]);

		act(() => stage()?.querySelector<HTMLButtonElement>('button[aria-label="Settings"]')?.click());
		expect(clicks).toEqual(["settings"]);
	});

	it("keeps focus where the open handler moved it inside the stage", () => {
		act(() =>
			root.render(
				<Dialog defaultOpen>
					<StageDialogContent
						onOpenAutoFocus={(event) => {
							event.preventDefault();
							document.querySelector<HTMLTextAreaElement>("#question")?.focus();
						}}
						artwork={
							<>
								<button type="button">First</button>
								<textarea id="question" />
							</>
						}
					>
						<DialogTitle>Ask</DialogTitle>
						<DialogDescription>Ask about the quote.</DialogDescription>
					</StageDialogContent>
				</Dialog>,
			),
		);
		expect(document.activeElement?.id).toBe("question");
	});

	it("falls back to the stage itself when the open handler only cancels the default focus", () => {
		act(() =>
			root.render(
				<Dialog defaultOpen>
					<StageDialogContent
						onOpenAutoFocus={(event) => event.preventDefault()}
						artwork={<button type="button">First</button>}
					>
						<DialogTitle>Ask</DialogTitle>
						<DialogDescription>Ask about the quote.</DialogDescription>
					</StageDialogContent>
				</Dialog>,
			),
		);
		expect(document.activeElement).toBe(stage());
	});

	it("shows no close button without a label, and still closes on a backdrop click", () => {
		openStage();
		expect(stage()?.textContent).toContain("Poster");
		expect(stage()?.querySelectorAll('button:not([aria-hidden="true"])')).toHaveLength(0);

		act(() => stage()?.querySelector<HTMLButtonElement>('button[aria-hidden="true"]')?.click());
		expect(stage()).toBeNull();
	});

	it("can keep the backdrop from closing the stage", () => {
		act(() =>
			root.render(
				<Dialog defaultOpen>
					<StageDialogContent dismissOnBackdrop={false} artwork={<p>Poster</p>}>
						<DialogTitle>Share poster</DialogTitle>
						<DialogDescription>Save it as an image.</DialogDescription>
					</StageDialogContent>
				</Dialog>,
			),
		);
		expect(stage()?.textContent).toContain("Poster");
		expect(document.querySelector('button[aria-hidden="true"]')).toBeNull();
	});
});
