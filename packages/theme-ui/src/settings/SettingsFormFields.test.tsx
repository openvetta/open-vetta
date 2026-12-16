// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { InputField } from "./SettingsFormFields";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mounted: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
	for (const { root, container } of mounted.splice(0)) {
		act(() => root.unmount());
		container.remove();
	}
});

function renderInputField(props: Parameters<typeof InputField>[0]): HTMLInputElement {
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	mounted.push({ root, container });
	act(() => root.render(<InputField {...props} />));
	const input = container.querySelector("input");
	if (!input) throw new Error("InputField did not render an input");
	return input;
}

describe("InputField aria contract", () => {
	it("把校验相关的 aria 属性原样交给 input", () => {
		const input = renderInputField({
			value: "~/.ssh/id_ed25519",
			onChange: () => {},
			"aria-label": "Private key",
			"aria-invalid": true,
			"aria-describedby": "identity-file-feedback",
			"aria-errormessage": "identity-file-feedback",
		});

		expect(input.getAttribute("aria-invalid")).toBe("true");
		expect(input.getAttribute("aria-describedby")).toBe("identity-file-feedback");
		expect(input.getAttribute("aria-errormessage")).toBe("identity-file-feedback");
	});

	it("id 交给 input，让外部 label 的 htmlFor 能聚焦它", () => {
		const input = renderInputField({ value: "", onChange: () => {}, id: "identity-file-input", "aria-label": "Private key" });
		expect(input.id).toBe("identity-file-input");
	});

	it("不带校验状态时不凭空造出 aria 属性", () => {
		const input = renderInputField({ value: "", onChange: () => {}, "aria-label": "Private key" });

		expect(input.getAttribute("aria-invalid")).toBeNull();
		expect(input.getAttribute("aria-describedby")).toBeNull();
		expect(input.getAttribute("aria-errormessage")).toBeNull();
	});
});
