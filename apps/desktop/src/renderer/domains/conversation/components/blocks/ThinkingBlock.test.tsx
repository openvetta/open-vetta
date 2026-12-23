// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) => {
			if (key === "messageList.progressGroup.thinking") return "正在思考";
			if (key === "thinkingBlock.title") return "思考过程";
			if (key === "thinkingBlock.lineCount") return `${values?.count} 行`;
			return key;
		},
	}),
}));

import { ThinkingBlockView } from "./ThinkingBlock";

describe("ThinkingBlockView", () => {
	it("历史思考是折叠条，正文默认不展开", () => {
		render(<ThinkingBlockView id="t1" text={"第一行\n第二行"} />);

		const toggle = screen.getByRole("button");
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		expect(screen.getByText("思考过程")).toBeTruthy();
		expect(screen.getByText("2 行")).toBeTruthy();
	});

	it("进行中时同样是收起的一行，不报还在变的行数", () => {
		render(<ThinkingBlockView id="t2" text={"第一行\n第二行"} pending />);

		expect(screen.getByRole("button").textContent).toBe("正在思考");
		expect(screen.queryByText(/第二行/)).toBeNull();
	});
});
