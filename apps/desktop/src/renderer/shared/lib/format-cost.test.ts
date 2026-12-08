import { describe, expect, it } from "vitest";
import { formatUsdCost } from "./format-cost";

describe("formatUsdCost", () => {
	it("keeps four decimals below one dollar", () => {
		expect(formatUsdCost(0.00123, "en-US")).toBe("$0.0012");
		expect(formatUsdCost(0.5, "en-US")).toBe("$0.5000");
	});

	it("keeps two decimals from one dollar up", () => {
		expect(formatUsdCost(1, "en-US")).toBe("$1.00");
		expect(formatUsdCost(123.456, "en-US")).toBe("$123.46");
		expect(formatUsdCost(1234.5, "en-US")).toBe("$1,234.50");
	});

	it("uses a plain dollar sign in Chinese too", () => {
		expect(formatUsdCost(1.2345, "zh-CN")).toBe("$1.23");
		expect(formatUsdCost(0.1234, "zh-CN")).toBe("$0.1234");
	});
});
