// @vitest-environment jsdom

import { type AutomationDraft, emptyAutomationDraft } from "@domains/scheduler/automation-draft";
import { describe, expect, it } from "vitest";
import { toSchedulerApprovalJsonData } from "./SchedulerApprovalFields";

function draftWith(patch: Partial<AutomationDraft>): AutomationDraft {
	return {
		...emptyAutomationDraft({ conversationCwd: "C:/default", template: "t", now: 0 }),
		name: "Daily",
		prompt: "Summarize",
		...patch,
	};
}

describe("scheduler approval payload", () => {
	it.each(["create", "update"] as const)("omits the host-only Claw field for %s", (operation) => {
		const payload = toSchedulerApprovalJsonData(draftWith({ notifyClaw: true }), operation);

		expect(payload).not.toHaveProperty("notifyClaw");
		expect(payload).not.toHaveProperty("agentProfileId");
		expect(payload).toMatchObject({ name: "Daily", prompt: "Summarize" });
	});

	it("keeps precheck in create payloads and clears it with null in update payloads", () => {
		const withPrecheck = draftWith({
			precheckCommand: "git diff --quiet",
			precheckTimeoutSeconds: 20,
		});
		expect(toSchedulerApprovalJsonData(withPrecheck, "create")).toMatchObject({
			precheck: { command: "git diff --quiet", timeoutSeconds: 20 },
		});
		expect(toSchedulerApprovalJsonData(withPrecheck, "update")).toMatchObject({
			precheck: { command: "git diff --quiet", timeoutSeconds: 20 },
		});
		expect(toSchedulerApprovalJsonData(draftWith({}), "update")).toMatchObject({ precheck: null });
		expect(toSchedulerApprovalJsonData(draftWith({}), "create")).not.toHaveProperty("precheck");
	});
});
