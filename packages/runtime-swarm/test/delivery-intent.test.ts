import { describe, expect, it } from "vitest";
import { deliveryIntentFor, type WorkInProgress } from "../src/index.js";

describe("delivery intent while handling work", () => {
	const answering: WorkInProgress = { askedBy: "leader", integratingRepliesFrom: [] };

	it("delivers a question back to the asker of the current work as inform", () => {
		expect(deliveryIntentFor("question", "leader", answering)).toBe("inform");
	});

	it("keeps a real question to anyone else in the same message", () => {
		const recipients = ["leader", "reviewer"];
		expect(recipients.map((recipient) => deliveryIntentFor("question", recipient, answering))).toEqual([
			"inform",
			"question",
		]);
	});

	it("delivers a question to a member whose reply is being integrated as inform", () => {
		const integrating: WorkInProgress = { integratingRepliesFrom: ["frontend", "backend"] };
		expect(deliveryIntentFor("question", "backend", integrating)).toBe("inform");
		expect(deliveryIntentFor("question", "tester", integrating)).toBe("question");
	});

	it("leaves questions alone when the sender is not handling any work", () => {
		expect(deliveryIntentFor("question", "leader", undefined)).toBe("question");
	});

	it("never upgrades an inform", () => {
		expect(deliveryIntentFor("inform", "reviewer", answering)).toBe("inform");
	});
});
