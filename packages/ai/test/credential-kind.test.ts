import { describe, expect, it } from "vitest";
import { isAnthropicSubscriptionToken } from "../src/protocol/credential-kind.js";

describe("isAnthropicSubscriptionToken", () => {
	it.each([
		["sk-ant-oat01-x", true],
		["  sk-ant-oat01-x \n", true],
		["sk-ant-api03-x", false],
		["", false],
		["prefix-sk-ant-oat", false],
	])("classifies %j as %s", (input, expected) => {
		expect(isAnthropicSubscriptionToken(input)).toBe(expected);
	});
});
