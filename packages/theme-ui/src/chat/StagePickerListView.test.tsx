// @vitest-environment jsdom

import { act, type JSX, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StagePickerListView, type StagePickerListViewProps } from "./StagePickerListView";

globalThis.ResizeObserver ??= class {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
	(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
	host = document.body.appendChild(document.createElement("div"));
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
});

const labels = { searchPlaceholder: "Search", clear: "None", empty: "Nothing found", error: "Failed", retry: "Retry" };

/** A small host: filters by the query and keeps the choice, as the real pickers do. */
function Picker(props: Partial<StagePickerListViewProps>): JSX.Element {
	const [query, setQuery] = useState("");
	const [selected, setSelected] = useState<string | null>("a");
	const options = [
		{ key: "a", title: "Alpha", selected: selected === "a" },
		{ key: "b", title: "Beta", selected: selected === "b" },
		{ key: "c", title: "Gamma", selected: selected === "c", disabled: true },
	].filter(({ title }) => title.toLowerCase().includes(query.toLowerCase()));
	return (
		<>
			<output>{selected ?? "none"}</output>
			<StagePickerListView
				sections={[{ listLabel: "Choices", options }]}
				labels={labels}
				searchVisible
				query={query}
				clearVisible={selected !== null}
				onQueryChange={setQuery}
				onSelect={setSelected}
				{...props}
			/>
		</>
	);
}

const render = (node: JSX.Element) => act(() => root.render(node));
const choice = () => host.querySelector("output")?.textContent;
const button = (text: string) =>
	[...host.querySelectorAll<HTMLElement>("button")].find((node) => node.textContent?.trim() === text);
const click = (text: string) => act(() => button(text)?.click());

function search(text: string): void {
	const input = host.querySelector<HTMLInputElement>('input[type="search"]');
	if (!input) throw new Error("no search box");
	act(() => {
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
}

describe("StagePickerListView", () => {
	it("searches, picks an option, and can go back to none", () => {
		render(<Picker />);
		search("bet");
		expect(button("Alpha")).toBeUndefined();
		click("Beta");
		expect(choice()).toBe("b");

		click("None");
		expect(choice()).toBe("none");
		expect(button("None")).toBeUndefined();
	});

	it("does not pick a disabled option", () => {
		render(<Picker />);
		expect(button("Gamma")).toBeDefined();
		click("Gamma");
		expect(choice()).toBe("a");
	});

	it("says so when nothing matches", () => {
		render(<Picker />);
		search("zzz");
		expect(host.textContent).toContain("Nothing found");
	});

	it("shows the failure instead of the options, with a way to retry", () => {
		render(<Picker status="error" onRetry={() => {}} />);
		expect(host.querySelector('[role="alert"]')?.textContent).toBe("Failed");
		expect(button("Retry")).toBeDefined();
		expect(button("Alpha")).toBeUndefined();
	});
});
