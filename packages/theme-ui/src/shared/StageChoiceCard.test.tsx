// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StageChoiceCard } from "./StageChoiceCard";

describe("StageChoiceCard", () => {
	let root: Root;
	let host: HTMLDivElement;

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

	it("announces selection the way its group expects: listbox options vs radio buttons", () => {
		act(() =>
			root.render(
				<>
					<StageChoiceCard selected>Project</StageChoiceCard>
					<StageChoiceCard role="radio" selected={false}>
						Version 2
					</StageChoiceCard>
				</>,
			),
		);
		const [option, radio] = host.querySelectorAll("button");
		expect([option.getAttribute("role"), option.getAttribute("aria-selected"), option.hasAttribute("aria-checked")]).toEqual([
			"option",
			"true",
			false,
		]);
		expect([radio.getAttribute("role"), radio.getAttribute("aria-checked"), radio.hasAttribute("aria-selected")]).toEqual([
			"radio",
			"false",
			false,
		]);
		// 放在表单里也不会误提交。
		expect(option.type).toBe("button");
	});

	it("draws the blue ring only on the selected card", () => {
		act(() =>
			root.render(
				<>
					<StageChoiceCard selected>A</StageChoiceCard>
					<StageChoiceCard selected={false}>B</StageChoiceCard>
				</>,
			),
		);
		const [selected, plain] = host.querySelectorAll("button");
		expect(selected.className).toContain("ring-blue-500");
		expect(plain.className).not.toContain("ring-blue-500");
	});
});
