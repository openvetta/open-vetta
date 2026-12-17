import { describe, expect, it } from "vitest";
import { parseMemberName, parseRecipient } from "../../src/index.js";

describe("worker names (contracts.md swarm_spawn)", () => {
	it("accepts lowercase names starting with a letter, up to 32 characters, with or without @", () => {
		for (const raw of ["frontend", "@api", "a", "be_2-x", `a${"b".repeat(31)}`]) {
			expect(parseMemberName(raw).ok).toBe(true);
		}
		expect(parseMemberName("@api")).toEqual({ ok: true, name: "api" });
	});

	it("rejects names outside the pattern", () => {
		for (const raw of ["", "Frontend", "2fast", "-x", "has space", "dot.name", `a${"b".repeat(32)}`]) {
			expect(parseMemberName(raw)).toEqual({ ok: false, error: "invalid" });
		}
	});

	it("keeps coordinator, all and user for the board itself", () => {
		for (const raw of ["coordinator", "all", "@user"]) {
			expect(parseMemberName(raw)).toEqual({ ok: false, error: "reserved" });
		}
	});

	it("lets posts address the coordinator and everyone, but not the user", () => {
		expect(parseRecipient("@coordinator")).toEqual({ ok: true, recipient: "coordinator" });
		expect(parseRecipient("all")).toEqual({ ok: true, recipient: "all" });
		expect(parseRecipient("frontend")).toEqual({ ok: true, recipient: "frontend" });
		expect(parseRecipient("user").ok).toBe(false);
	});
});
