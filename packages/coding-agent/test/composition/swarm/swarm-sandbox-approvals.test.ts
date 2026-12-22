import { existsSync } from "node:fs";
import { SessionExtensionFunctionRegistry } from "@vetta/runtime-core/session-extensions";
import { afterEach, describe, expect, it } from "vitest";
import {
	CODING_AGENT_SANDBOX_AUTHORIZATION_FUNCTION,
	type CodingAgentSandboxAuthorizationFunctionRequest,
} from "../../../src/execution/sandbox/authorization-contract.js";
import { assistantTurns, createSwarmHarness, lastMessage, messageText, type SwarmHarness } from "./swarm-harness.js";

const canRunSeatbelt = process.platform === "darwin" && existsSync("/usr/bin/sandbox-exec");

describe.skipIf(!canRunSeatbelt)("a sandboxed worker's escalation request", () => {
	let harness: SwarmHarness | undefined;
	let host: SessionExtensionFunctionRegistry | undefined;

	afterEach(async () => {
		await harness?.dispose();
		host?.close();
		harness = undefined;
		host = undefined;
	});

	it(
		"is shown in the coordinator's session, named after the worker, and a denial stops the command",
		{
			timeout: 60_000,
		},
		async () => {
			const requests: CodingAgentSandboxAuthorizationFunctionRequest[] = [];
			host = new SessionExtensionFunctionRegistry();
			host.register(CODING_AGENT_SANDBOX_AUTHORIZATION_FUNCTION, async (request) => {
				requests.push(request);
				return "deny";
			});
			let workerSawDenial = "";
			harness = await createSwarmHarness({
				executionMode: "sandbox",
				sessionExtensionFunctions: host,
				script: ({ speaker, context }) => {
					if (speaker.kind === "worker") {
						if (assistantTurns(context) === 0) {
							return {
								toolCalls: [
									{
										id: "fetch",
										name: "bash",
										arguments: {
											command: "echo fetched > fetched.txt",
											sandbox_permissions: "network",
											justification: "Fetch the release notes",
										},
									},
								],
							};
						}
						workerSawDenial = messageText(lastMessage(context) ?? { role: "user", content: "", timestamp: 0 });
						return { text: "DONE-frontend" };
					}
					if (assistantTurns(context) === 0) {
						return {
							toolCalls: [
								{
									id: "spawn",
									name: "swarm_spawn",
									arguments: {
										goal: "Ship it",
										workers: [{ name: "frontend", kind: "general", brief: "Fetch the notes." }],
									},
								},
							],
						};
					}
					return { text: "Waiting for the workers." };
				},
			});
			const running = harness;

			await running.session.prompt("Use a worker to fetch the notes.");
			await running.until(() => workerSawDenial !== "", "the worker to see the denial");

			expect(requests).toEqual([
				expect.objectContaining({
					sessionId: "coordinator",
					origin: expect.objectContaining({ kind: "swarm-worker", taskName: "frontend" }),
					capability: "network",
					justification: "Fetch the release notes",
				}),
			]);
			expect(requests[0]?.origin?.sessionId).not.toBe("coordinator");
			expect(workerSawDenial).toContain("denied");
			expect(existsSync(`${running.workspace}/fetched.txt`)).toBe(false);
		},
	);
});
