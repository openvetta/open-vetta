import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assistantTurns, contextText, createSwarmHarness, lastMessage, type SwarmHarness } from "./swarm-harness.js";

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

describe("a swarm in a coordinator session", () => {
	it(
		"spawns two workers that write in their copies, lands both, ends, and gives the coordinator its tools back",
		{ timeout: 60_000 },
		async () => {
			const landed = new Set<string>();
			let ended = false;
			const harness = await createSwarmHarness({
				script: ({ speaker, context }) => {
					if (speaker.kind === "worker") {
						if (assistantTurns(context) === 0) {
							return {
								toolCalls: [
									{
										id: `write-${speaker.name}`,
										name: "write",
										arguments: { path: `${speaker.name}.txt`, content: `written by ${speaker.name}\n` },
									},
								],
							};
						}
						return { text: `DONE-${speaker.name}: wrote ${speaker.name}.txt, ready to land.` };
					}
					const text = contextText(context);
					if (lastMessage(context)?.role === "toolResult") {
						if (landed.size === 2 && !ended) {
							ended = true;
							return {
								toolCalls: [{ id: "end", name: "swarm_end", arguments: { summary: "Both files are in." } }],
							};
						}
						return { text: "Waiting for the workers." };
					}
					if (!text.includes("Spawned @")) {
						return {
							toolCalls: [
								{
									id: "spawn",
									name: "swarm_spawn",
									arguments: {
										goal: "Ship it",
										workers: [
											{ name: "alpha", kind: "general", brief: "Write alpha.txt." },
											{ name: "beta", kind: "general", brief: "Write beta.txt." },
										],
									},
								},
							],
						};
					}
					const ready = ["alpha", "beta"].filter((name) => text.includes(`DONE-${name}`) && !landed.has(name));
					if (ready.length === 0) return { text: "Waiting for the workers." };
					for (const name of ready) landed.add(name);
					return {
						toolCalls: ready.map((name) => ({
							id: `land-${name}`,
							name: "swarm_land",
							arguments: { worker: name },
						})),
					};
				},
			});
			harnesses.push(harness);

			const firstCall = harness.calls.length;
			await harness.session.prompt("Split this between two workers.");
			await harness.until(() => ended && harness.swarmEnded(), "the swarm to end", 45_000);
			await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");

			// Both workers' files landed in the coordinator's directory without conflict markers.
			for (const name of ["alpha", "beta"]) {
				const content = await readFile(join(harness.workspace, `${name}.txt`), "utf8");
				expect(content).toBe(`written by ${name}\n`);
				expect(content).not.toMatch(/^(<{7}|>{7}|={7})/m);
			}

			const coordinatorCalls = harness.calls
				.slice(firstCall)
				.filter(({ speaker }) => speaker.kind === "coordinator");
			// While workers lived, the coordinator could not write; once the swarm ended, it could again.
			const whileRunning = coordinatorCalls.find(({ toolNames }) => toolNames.includes("swarm_land"));
			expect(whileRunning?.toolNames).not.toContain("write");
			expect(whileRunning?.toolNames).toContain("board_post");

			// The UI saw each worker's change waiting to land, then landed, and finally the swarm gone.
			const views = harness.views.filter((view) => view !== null);
			const sawUnlanded = (name: string) =>
				views.some((view) =>
					view.members.some(
						(entry) => entry.name === name && entry.unlandedChanges && entry.unlandedFileCount === 1,
					),
				);
			expect(sawUnlanded("alpha") && sawUnlanded("beta")).toBe(true);
			expect(views.some((view) => view.unlandedFileCount === 2)).toBe(true);
			const lastLive = views.at(-1);
			// The card hangs on the call that spawned the first worker; nothing ran a background command.
			expect(views.every((view) => view.originToolCallId === "spawn")).toBe(true);
			// The plan the coordinator wrote reaches the UI: running while workers work, done once it ends the swarm.
			expect(views.some((view) => view.tasks.every(({ status }) => status === "in_progress"))).toBe(true);
			expect(lastLive).toMatchObject({
				goal: "Ship it",
				tasks: [
					{ id: 1, title: "Write alpha.txt.", worker: "alpha", status: "done" },
					{ id: 2, title: "Write beta.txt.", worker: "beta", status: "done" },
				],
			});
			expect(lastLive).toMatchObject({ costPauseLimit: null, mayExcludeExternalCost: false, unlandedFileCount: 0 });
			expect(lastLive?.members.map(({ name, kind, workingCopy }) => ({ name, kind, workingCopy }))).toEqual([
				{ name: "alpha", kind: "general", workingCopy: { kind: "copy", copyKind: "git-worktree" } },
				{ name: "beta", kind: "general", workingCopy: { kind: "copy", copyKind: "git-worktree" } },
			]);
			expect(lastLive?.members.every(({ sessionFile }) => typeof sessionFile === "string")).toBe(true);
			expect(
				lastLive?.landings.map((landing) => (landing.kind === "landed" ? [landing.member, landing.files] : null)),
			).toEqual(
				expect.arrayContaining([
					["alpha", ["alpha.txt"]],
					["beta", ["beta.txt"]],
				]),
			);
			expect(harness.views.at(-1)?.phase.kind).toBe("ended");

			// Posts arrive once each, in order, with nothing skipped.
			expect(harness.posts.map(({ seq }) => seq)).toEqual(harness.posts.map((_, index) => index + 1));
			expect(lastLive?.lastPostSeq).toBeLessThanOrEqual(harness.posts.length);
			// Views are pushed whole but coalesced: fewer pushes than records written, never the same twice running.
			const records = harness.session
				.readDocument()
				.entries.filter((entry) => entry.type === "custom" && entry.customType.startsWith("swarm_"));
			expect(harness.views.length).toBeLessThan(records.length);
			for (let index = 1; index < harness.views.length; index++) {
				expect(harness.views[index]).not.toEqual(harness.views[index - 1]);
			}

			// The workers' replies reached the coordinator's model, but the timeline shows none of them.
			const coordinatorSaw = coordinatorCalls.map(({ context }) => contextText(context)).join("\n");
			expect(coordinatorSaw).toContain("DONE-alpha");
			expect(
				harness.events.filter(
					(event) => event.type === "conversation.context.appended" && event.contextType === "swarm-delivery",
				),
			).toEqual([]);
			expect(
				harness.session
					.readHistory()
					.filter((entry) => entry.type === "custom_marker" && entry.customType === "swarm-delivery")
					.map((entry) => (entry.type === "custom_marker" ? (entry.displayText ?? null) : null)),
			).not.toContainEqual(expect.stringContaining("DONE-"));

			await harness.session.prompt("Thanks.");
			const after = harness.calls.at(-1);
			expect(after?.speaker.kind).toBe("coordinator");
			expect(after?.toolNames).toContain("write");
			expect(after?.toolNames).toContain("swarm_spawn");
			expect(after?.toolNames).not.toContain("swarm_land");

			// Workers never saw the coordinator's tools, nor the question tool.
			const workerTools = new Set(
				harness.calls.filter(({ speaker }) => speaker.kind === "worker").flatMap(({ toolNames }) => toolNames),
			);
			expect(workerTools.has("write")).toBe(true);
			expect(workerTools.has("board_post")).toBe(true);
			for (const hidden of ["swarm_spawn", "swarm_land", "swarm_end", "ask_user_question", "spawn_agent"]) {
				expect(workerTools.has(hidden)).toBe(false);
			}
		},
	);
});
