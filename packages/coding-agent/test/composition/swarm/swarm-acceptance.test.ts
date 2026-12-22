import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Context } from "@vetta/ai";
import { WorkingCopyService } from "@vetta/runtime-node/working-copy";
import { afterEach, describe, expect, it } from "vitest";
import {
	CODING_AGENT_SWARM_END,
	CODING_AGENT_SWARM_READ_VIEW,
	CODING_AGENT_SWARM_RESTORE_DISCARD,
	CODING_AGENT_SWARM_RESUME_AFTER_RESTART,
} from "../../../src/composition/swarm/swarm-session-extension-contract.js";
import { CODING_AGENT_WORK_STOP_ALL } from "../../../src/execution/background/background-work-session-extension-contract.js";
import {
	contextText,
	createSwarmHarness,
	lastMessage,
	type ModelCall,
	type ScriptedTurn,
	type SwarmHarness,
} from "./swarm-harness.js";

/**
 * Phase 2 acceptance: each scenario runs the real composition, real git working copies and a
 * scripted model, from the user's first message to the files in the coordinator's directory.
 */

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

const LONG = 60_000;

type Step = { readonly id: string; readonly name: string; readonly arguments: Record<string, unknown> };

function called(context: Context, tool: string, id?: string): boolean {
	return context.messages.some(
		(message) =>
			message.role === "assistant" &&
			message.content.some((part) => part.type === "toolCall" && part.name === tool && (!id || part.id === id)),
	);
}

function calling(...steps: Step[]): ScriptedTurn {
	return { toolCalls: steps };
}

function write(id: string, path: string, content: string): Step {
	return { id, name: "write", arguments: { path, content } };
}

function spawn(...names: string[]): ScriptedTurn {
	return calling({
		id: "spawn",
		name: "swarm_spawn",
		arguments: {
			goal: "Ship it",
			workers: names.map((name) => ({ name, kind: "general", brief: `Brief for ${name}.` })),
		},
	});
}

let landCalls = 0;
function land(...names: string[]): ScriptedTurn {
	return calling(
		...names.map((name) => ({ id: `land-${++landCalls}`, name: "swarm_land", arguments: { worker: name } })),
	);
}

/** The coordinator spawns `names` once; afterwards `next` decides, given everything it has seen. */
function coordinator(names: readonly string[], next: (seen: string, call: ModelCall) => ScriptedTurn | undefined) {
	return (call: ModelCall): ScriptedTurn => {
		const seen = contextText(call.context);
		if (!called(call.context, "swarm_spawn")) return spawn(...names);
		return next(seen, call) ?? { text: "Waiting for the workers." };
	};
}

async function workspaceFile(harness: SwarmHarness, name: string): Promise<string | null> {
	return await readFile(join(harness.workspace, name), "utf8").catch(() => null);
}

async function copiesHold(harness: SwarmHarness, name: string): Promise<boolean> {
	const entries = await readdir(join(harness.root, "copies"), { recursive: true, withFileTypes: true }).catch(
		() => [],
	);
	return entries.some((entry) => entry.isFile() && entry.name === name);
}

function view(harness: SwarmHarness) {
	return harness.session.invokeExtension(CODING_AGENT_SWARM_READ_VIEW, undefined);
}

function member(harness: SwarmHarness, name: string) {
	return harness.latestView()?.members.find((entry) => entry.name === name);
}

describe("swarm phase 2 acceptance", () => {
	it("three workers ask each other, get automatic replies, and all three land", { timeout: 60_000 }, async () => {
		const landed = new Set<string>();
		let ended = false;
		const harness = await createSwarmHarness({
			script: (call) => {
				const { speaker, context } = call;
				if (speaker.kind === "worker") {
					const seen = contextText(context);
					const name = speaker.name;
					// @alpha needs @beta's port; @gamma needs @alpha's colour; @beta needs nothing.
					const answer = { alpha: "ANSWER-alpha: blue", beta: "ANSWER-beta: 8080", gamma: "" }[name] ?? "";
					const needs = { alpha: ["beta", "ANSWER-beta", "8080"], gamma: ["alpha", "ANSWER-alpha", "blue"] }[name];
					if (needs && !called(context, "board_post")) {
						return calling({
							id: `ask-${name}`,
							name: "board_post",
							arguments: { to: [needs[0]], intent: "question", text: `QUESTION-${name}: what should I use?` },
						});
					}
					const ready = !needs || seen.includes(needs[1] ?? "");
					if (ready && !called(context, "write")) {
						return calling(write(`write-${name}`, `${name}.txt`, `${needs?.[2] ?? name}\n`));
					}
					return { text: `${ready ? `DONE-${name}` : `Asked a question.`} ${answer}`.trim() };
				}
				return coordinator(["alpha", "beta", "gamma"], (seen) => {
					if (lastMessage(context)?.role === "toolResult" && landed.size === 3 && !ended) {
						ended = true;
						return calling({ id: "end", name: "swarm_end", arguments: { summary: "All three landed." } });
					}
					const ready = ["alpha", "beta", "gamma"].filter(
						(name) => seen.includes(`DONE-${name}`) && !landed.has(name),
					);
					for (const name of ready) landed.add(name);
					return ready.length > 0 ? land(...ready) : undefined;
				})(call);
			},
		});
		harnesses.push(harness);
		await harness.session.prompt("Build it with three workers.");
		await harness.until(() => ended && harness.swarmEnded(), "the swarm to end", 45_000);

		expect(await workspaceFile(harness, "alpha.txt")).toBe("8080\n");
		expect(await workspaceFile(harness, "beta.txt")).toBe("beta\n");
		expect(await workspaceFile(harness, "gamma.txt")).toBe("blue\n");

		const questions = harness.posts.flatMap((post) =>
			post.source === "model" && post.intent === "question" ? [[post.author, post.to]] : [],
		);
		expect(questions).toEqual(
			expect.arrayContaining([
				["alpha", ["beta"]],
				["gamma", ["alpha"]],
			]),
		);
		const autoReplies = harness.posts.flatMap((post) =>
			post.source === "auto-reply" ? post.to.map((asker) => [post.author, asker]) : [],
		);
		expect(autoReplies).toEqual(
			expect.arrayContaining([
				["beta", "alpha"],
				["alpha", "gamma"],
				["alpha", "coordinator"],
				["beta", "coordinator"],
				["gamma", "coordinator"],
			]),
		);
	});

	it(
		"the later of two workers editing one file conflicts, resolves in its copy, and lands again",
		{ timeout: 60_000 },
		async () => {
			let landedAlpha = false;
			let betaLandings = 0;
			const harness = await createSwarmHarness({
				script: (call) => {
					const { speaker, context } = call;
					if (speaker.kind === "worker") {
						const name = speaker.name;
						const seen = contextText(context);
						if (name === "beta" && seen.includes("hit conflicts in: README.md")) {
							if (!called(context, "write", "resolve"))
								return calling(write("resolve", "README.md", "alpha\nbeta\n"));
							return { text: "RESOLVED-beta" };
						}
						if (!called(context, "write")) {
							// @beta starts later so that @alpha lands first.
							return {
								...calling(write(`write-${name}`, "README.md", `${name}\n`)),
								delayMs: name === "beta" ? 300 : 0,
							};
						}
						return { text: `DONE-${name}` };
					}
					return coordinator(["alpha", "beta"], (seen) => {
						if (!landedAlpha && seen.includes("DONE-alpha")) {
							landedAlpha = true;
							return land("alpha");
						}
						const betaReady =
							(betaLandings === 0 && seen.includes("DONE-beta")) ||
							(betaLandings === 1 && seen.includes("RESOLVED-beta"));
						if (landedAlpha && betaReady) {
							betaLandings++;
							return land("beta");
						}
						return undefined;
					})(call);
				},
			});
			harnesses.push(harness);
			await harness.session.prompt("Both of you edit the README.");
			await harness.until(
				() => betaLandings === 2 && (member(harness, "beta")?.unlandedFileCount ?? 1) === 0,
				"@beta to land again",
				45_000,
			);

			expect(await workspaceFile(harness, "README.md")).toBe("alpha\nbeta\n");
			expect(
				harness.posts.some(
					(post) =>
						post.source === "system" &&
						post.notice.kind === "sync-conflict" &&
						post.notice.member === "beta" &&
						post.notice.files.includes("README.md"),
				),
			).toBe(true);
			// The conflict never reached the coordinator's directory: only clean landings are recorded.
			const landings = (await view(harness))?.landings ?? [];
			expect(landings.map((landing) => (landing.kind === "landed" ? landing.member : landing.kind))).toEqual([
				"alpha",
				"beta",
			]);
		},
	);

	it(
		"a worker removed with its changes discarded is restored from the landing record",
		{ timeout: 60_000 },
		async () => {
			let removed = false;
			const harness = await createSwarmHarness({
				script: (call) => {
					const { speaker, context } = call;
					if (speaker.kind === "worker") {
						if (!called(context, "write"))
							return calling(write(`write-${speaker.name}`, `${speaker.name}.txt`, speaker.name));
						// @beta keeps the swarm open while @alpha leaves.
						return speaker.name === "beta"
							? { text: "still going", delayMs: LONG }
							: { text: `DONE-${speaker.name}` };
					}
					return coordinator(["alpha", "beta"], (seen) => {
						if (removed || !seen.includes("DONE-alpha")) return undefined;
						removed = true;
						return calling({
							id: "remove",
							name: "swarm_remove",
							arguments: { worker: "alpha", changes: "discard" },
						});
					})(call);
				},
			});
			harnesses.push(harness);
			await harness.session.prompt("Try something with two workers.");
			await harness.until(() => member(harness, "alpha")?.state.kind === "retired", "@alpha to be removed", 30_000);

			expect(await workspaceFile(harness, "alpha.txt")).toBeNull();
			expect(await copiesHold(harness, "alpha.txt")).toBe(false);
			const discarded = (await view(harness))?.landings.find((landing) => landing.kind === "discarded");
			expect(discarded).toMatchObject({ member: "alpha", status: "discarded" });

			expect(
				await harness.session.invokeExtension(CODING_AGENT_SWARM_RESTORE_DISCARD, {
					landingId: discarded?.id ?? "",
				}),
			).toEqual({ ok: true });
			expect((await view(harness))?.landings.find(({ id }) => id === discarded?.id)).toMatchObject({
				status: "restored",
			});
			expect(await copiesHold(harness, "alpha.txt")).toBe(true);
			// Restoring brings the copy back; it does not write into the coordinator's directory.
			expect(await workspaceFile(harness, "alpha.txt")).toBeNull();
			// A second restore of the same record is refused.
			expect(
				await harness.session.invokeExtension(CODING_AGENT_SWARM_RESTORE_DISCARD, {
					landingId: discarded?.id ?? "",
				}),
			).toMatchObject({ ok: false });
		},
	);

	describe("a retired worker's restored changes", () => {
		/** @alpha writes a file and is removed with its changes discarded; @beta keeps the swarm open. */
		async function discardedAlpha(afterRestore: (seen: string) => ScriptedTurn | undefined) {
			let removed = false;
			const harness = await createSwarmHarness({
				script: (call) => {
					const { speaker, context } = call;
					if (speaker.kind === "worker") {
						if (speaker.name === "beta") return { text: "still going", delayMs: LONG };
						if (!called(context, "write")) return calling(write("write-alpha", "alpha.txt", "alpha"));
						return { text: "DONE-alpha" };
					}
					return coordinator(["alpha", "beta"], (seen) => {
						if (!removed && seen.includes("DONE-alpha")) {
							removed = true;
							return calling({
								id: "remove",
								name: "swarm_remove",
								arguments: { worker: "alpha", changes: "discard" },
							});
						}
						return removed ? afterRestore(seen) : undefined;
					})(call);
				},
			});
			harnesses.push(harness);
			await harness.session.prompt("Two workers, one leaves.");
			await harness.until(() => member(harness, "alpha")?.state.kind === "retired", "@alpha to be removed", 30_000);
			const discarded = (await view(harness))?.landings.find((landing) => landing.kind === "discarded");
			const restore = () =>
				harness.session.invokeExtension(CODING_AGENT_SWARM_RESTORE_DISCARD, { landingId: discarded?.id ?? "" });
			return { harness, restore };
		}

		it("the coordinator lands them, once, into its own directory", { timeout: 60_000 }, async () => {
			let landed = false;
			const { harness, restore } = await discardedAlpha((seen) => {
				if (landed || !seen.includes("Land alpha now.")) return undefined;
				landed = true;
				return land("alpha");
			});
			expect(member(harness, "alpha")?.unlandedFileCount).toBe(0);

			expect(await restore()).toEqual({ ok: true });
			// A second restore changes nothing.
			expect(await restore()).toMatchObject({ ok: false });
			// The worker stays retired and out of the active count; its copy counts as waiting to land.
			const restored = await view(harness);
			expect(restored?.members.find(({ name }) => name === "alpha")).toMatchObject({
				state: { kind: "retired" },
				unlandedFileCount: 1,
			});
			expect(restored?.unlandedFileCount).toBe(1);
			expect(await workspaceFile(harness, "alpha.txt")).toBeNull();

			await harness.session.prompt("Land alpha now.");
			await harness.until(
				() => Boolean(harness.latestView()?.landings.some((landing) => landing.kind === "landed")),
				"the restored changes to land",
				30_000,
			);
			expect(await workspaceFile(harness, "alpha.txt")).toBe("alpha");
			expect(member(harness, "alpha")).toMatchObject({ state: { kind: "retired" }, unlandedFileCount: 0 });
			expect(harness.latestView()?.landings.filter((landing) => landing.kind === "landed")).toHaveLength(1);
			// Landing again is refused and writes nothing new.
			await harness.session.prompt("Land alpha now.");
			expect(harness.latestView()?.landings.filter((landing) => landing.kind === "landed")).toHaveLength(1);
		});

		it("are listed when the swarm ends, and land or discard as the user chooses", { timeout: 60_000 }, async () => {
			const { harness, restore } = await discardedAlpha(() => undefined);
			await restore();
			await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");

			expect(await harness.session.invokeExtension(CODING_AGENT_SWARM_END, {})).toEqual({
				ok: false,
				error: "needs-user-choice",
				workers: ["alpha"],
			});
			expect(
				await harness.session.invokeExtension(CODING_AGENT_SWARM_END, { choice: { kind: "discard-all" } }),
			).toEqual({ ok: true });
			await harness.until(() => harness.swarmEnded(), "the swarm to end");
			expect(await workspaceFile(harness, "alpha.txt")).toBeNull();
			expect(await copiesHold(harness, "alpha.txt")).toBe(false);
		});

		it("land from the end stage", { timeout: 60_000 }, async () => {
			const { harness, restore } = await discardedAlpha(() => undefined);
			await restore();
			await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");
			await harness.session.invokeExtension(CODING_AGENT_SWARM_END, {});
			expect(
				await harness.session.invokeExtension(CODING_AGENT_SWARM_END, { choice: { kind: "land-all" } }),
			).toEqual({
				ok: true,
			});
			await harness.until(() => harness.swarmEnded(), "the swarm to end");
			expect(await workspaceFile(harness, "alpha.txt")).toBe("alpha");
		});
	});

	it(
		"a stopped swarm resumes on the user's message, and after a restart continues to a landing",
		{ timeout: 60_000 },
		async () => {
			let finish = false;
			let directed = false;
			let landed = false;
			const harness = await createSwarmHarness({
				script: (call) => {
					const { speaker, context } = call;
					if (speaker.kind === "worker") {
						if (!called(context, "write")) return calling(write("write-alpha", "alpha.txt", "alpha\n"));
						return finish ? { text: "DONE-alpha" } : { text: "still going", delayMs: LONG };
					}
					return coordinator(["alpha"], (seen) => {
						// A message after a stop voids the old work; the coordinator hands @alpha its task again.
						if (!directed && seen.includes("Carry on.")) {
							directed = true;
							return calling({
								id: "redirect",
								name: "board_post",
								arguments: { to: ["alpha"], intent: "question", text: "Finish alpha.txt, then reply." },
							});
						}
						if (landed || !seen.includes("DONE-alpha")) return undefined;
						landed = true;
						return land("alpha");
					})(call);
				},
			});
			harnesses.push(harness);
			const workerCalls = () => harness.calls.filter(({ speaker }) => speaker.kind === "worker").length;
			await harness.session.prompt("One worker, please.");
			await harness.until(() => workerCalls() >= 2, "@alpha to stall mid-turn");

			// Stop: the swarm pauses and keeps @alpha's change in its copy.
			await harness.session.invokeExtension(CODING_AGENT_WORK_STOP_ALL, undefined);
			await harness.until(() => harness.latestView()?.phase.kind === "paused", "the pause");
			await harness.until(
				() => member(harness, "alpha")?.unlandedFileCount === 1,
				"the stopped turn's file to count",
			);

			// The user's next message resumes it, and the coordinator sets @alpha going again.
			const beforeResume = workerCalls();
			await harness.session.prompt("Carry on.");
			await harness.until(() => harness.latestView()?.phase.kind === "running", "the resume");
			await harness.until(() => workerCalls() > beforeResume, "@alpha to resume");

			// Restart mid-turn: the swarm comes back paused until the user continues.
			await harness.reopen();
			expect((await view(harness))?.phase).toMatchObject({ kind: "paused", reason: "app-restart" });
			finish = true;
			expect(
				await harness.session.invokeExtension(CODING_AGENT_SWARM_RESUME_AFTER_RESTART, { decision: "continue" }),
			).toEqual({ ok: true });
			await harness.until(
				() => Boolean(harness.latestView()?.landings.some((landing) => landing.kind === "landed")),
				"@alpha to land",
				30_000,
			);
			expect(await workspaceFile(harness, "alpha.txt")).toBe("alpha\n");
		},
	);

	it("a worker whose idle copy was cleaned up gets it back when it works again", { timeout: 60_000 }, async () => {
		let asked = false;
		let landed = false;
		const harness = await createSwarmHarness({
			script: (call) => {
				const { speaker, context } = call;
				if (speaker.kind === "worker") {
					if (!contextText(context).includes("Now write it.")) return { text: "DONE-looking" };
					if (!called(context, "write")) return calling(write("write-alpha", "alpha.txt", "alpha\n"));
					return { text: "DONE-writing" };
				}
				return coordinator(["alpha"], (seen) => {
					if (!asked && seen.includes("Carry on.")) {
						asked = true;
						return calling({
							id: "ask",
							name: "board_post",
							arguments: { to: ["alpha"], intent: "question", text: "Now write it." },
						});
					}
					if (landed || !seen.includes("DONE-writing")) return undefined;
					landed = true;
					return land("alpha");
				})(call);
			},
		});
		harnesses.push(harness);
		await harness.session.prompt("One worker, please.");
		await harness.until(() => member(harness, "alpha")?.state.kind === "idle", "@alpha to finish looking");
		await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");
		await harness.reopen();
		const copies = new WorkingCopyService({ root: join(harness.root, "copies"), resolveGit: async () => "git" });
		// Idle for no time at all counts, so everything without unlanded work goes.
		expect(await copies.prune(0)).toHaveLength(1);

		await harness.session.prompt("Carry on.");

		await harness.until(
			() => Boolean(harness.latestView()?.landings.some((landing) => landing.kind === "landed")),
			"@alpha to land",
			30_000,
		);
		expect(await workspaceFile(harness, "alpha.txt")).toBe("alpha\n");
	});

	it(
		"ending with unlanded changes asks the user, then lands and discards as chosen",
		{ timeout: 60_000 },
		async () => {
			const harness = await createSwarmHarness({
				script: (call) => {
					const { speaker, context } = call;
					if (speaker.kind === "worker") {
						if (!called(context, "write"))
							return calling(write(`write-${speaker.name}`, `${speaker.name}.txt`, speaker.name));
						return { text: `DONE-${speaker.name}` };
					}
					return coordinator(["alpha", "beta"], () => undefined)(call);
				},
			});
			harnesses.push(harness);
			await harness.session.prompt("Two workers, then I decide.");
			await harness.until(
				() =>
					["alpha", "beta"].every(
						(name) => member(harness, name)?.state.kind === "idle" && member(harness, name)?.unlandedChanges,
					),
				"both workers to finish with changes",
				30_000,
			);
			await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");

			expect(await harness.session.invokeExtension(CODING_AGENT_SWARM_END, {})).toEqual({
				ok: false,
				error: "needs-user-choice",
				workers: ["alpha", "beta"],
			});
			expect((await view(harness))?.phase.kind).toBe("ending");

			expect(
				await harness.session.invokeExtension(CODING_AGENT_SWARM_END, {
					choice: { kind: "per-worker", decisions: { alpha: "land", beta: "discard" } },
				}),
			).toEqual({ ok: true });
			await harness.until(() => harness.swarmEnded(), "the swarm to end");
			expect(await workspaceFile(harness, "alpha.txt")).toBe("alpha");
			expect(await workspaceFile(harness, "beta.txt")).toBeNull();
		},
	);
});
