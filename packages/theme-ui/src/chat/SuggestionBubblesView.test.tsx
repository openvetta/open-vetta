// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SuggestionBubblesView } from "./SuggestionBubblesView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
});

afterEach(() => {
	act(() => {
		root.unmount();
	});
	container.remove();
});

describe("SuggestionBubblesView", () => {
	it("triggers send on click and unmounts immediately when cleared without leaving an exit container", () => {
		const sent: string[] = [];
		const renderWith = (suggestions: readonly string[]) => {
			act(() => {
				root.render(
					<SuggestionBubblesView
						suggestions={suggestions}
						sendTooltip="Click to send"
						onSend={(text) => sent.push(text)}
					/>,
				);
			});
		};

		renderWith(["继续补充测试", "顺便检查边界"]);
		const buttons = container.querySelectorAll("button");
		expect(buttons.length).toBe(2);

		act(() => {
			buttons[0]?.click();
		});
		expect(sent).toEqual(["继续补充测试"]);

		renderWith([]);
		expect(container.querySelectorAll("button").length).toBe(0);
	});
});
