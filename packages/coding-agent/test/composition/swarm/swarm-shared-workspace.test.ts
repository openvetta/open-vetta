import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	CODING_AGENT_SWARM_READ_VIEW,
	CODING_AGENT_SWARM_RESUME_AFTER_RESTART,
} from "../../../src/composition/swarm/swarm-session-extension-contract.js";
import {
	assistantTurns,
	createSwarmHarness,
	lastMessage,
	messageText,
	type ScriptedTurn,
	type SwarmHarness,
} from "./swarm-harness.js";

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

const write = (id: string, path: string): ScriptedTurn => ({
	toolCalls: [{ id, name: "write", arguments: { path, content: `${id}\n` } }],
});
const spawn = (id: string, workers: readonly { name: string; paths: readonly string[] }[]): ScriptedTurn => ({
	toolCalls: [
		{
			id,
			name: "swarm_spawn",
			arguments: {
				goal: "Two pages",
				workspace: "shared",
				workers: workers.map((worker) => ({ ...worker, kind: "general", brief: `Write ${worker.name}.` })),
			},
		},
	],
});
const lastText = (context: Parameters<typeof lastMessage>[0]): string => {
	const message = lastMessage(context);
	return message ? messageText(message) : "";
};

describe("a swarm in the shared directory", () => {
	it(
		"refuses overlapping paths, then lets each worker write its own in place, across a restart",
		{ timeout: 60_000 },
		async () => {
			const coordinatorSaw: string[] = [];
			const homeSaw: string[] = [];
			let held = true;
			let wroteAgain = false;
			const harness = await createSwarmHarness({
				script: ({ speaker, context }) => {
					if (speaker.kind === "worker") {
						if (speaker.name !== "home") return { text: "DONE-login" };
						const turn = assistantTurns(context);
						if (turn > 0) homeSaw.push(lastText(context));
						if (turn === 0) return write("own", "pages/home.txt");
						if (turn === 1) return write("other", "pages/login.txt");
						// Held here until the app restarts.
						if (held) return { text: "never sent", delayMs: 60_000 };
						if (!wroteAgain) {
							wroteAgain = true;
							return write("late-own", "pages/home.txt");
						}
						return { text: "DONE-home" };
					}
					const turn = assistantTurns(context);
					if (turn > 0) coordinatorSaw.push(lastText(context));
					if (turn === 0) {
						return spawn("overlap", [
							{ name: "home", paths: ["pages"] },
							{ name: "login", paths: ["pages/login.txt"] },
						]);
					}
					if (turn === 1) {
						return spawn("split", [
							{ name: "home", paths: ["pages/home.txt"] },
							{ name: "login", paths: ["pages/login.txt"] },
						]);
					}
					return { text: "Waiting." };
				},
			});
			harnesses.push(harness);
			await harness.session.prompt("Two pages, please.");
			await harness.until(() => homeSaw.length >= 2, "@home to try both files");

			expect(coordinatorSaw[0]).toContain("pages/login.txt overlaps pages, claimed by @home");
			expect(coordinatorSaw[1]).toContain("nothing to land");
			expect(await readFile(join(harness.workspace, "pages", "home.txt"), "utf8")).toBe("own\n");
			expect(homeSaw[1]).toContain("not inside your write claims");
			expect(existsSync(join(harness.workspace, "pages", "login.txt"))).toBe(false);
			expect(existsSync(join(harness.root, "copies"))).toBe(false);

			await harness.reopen();
			const view = await harness.session.invokeExtension(CODING_AGENT_SWARM_READ_VIEW, undefined);
			expect(view?.members.map(({ name, workingCopy }) => [name, workingCopy])).toEqual([
				["home", { kind: "claims", paths: ["pages/home.txt"] }],
				["login", { kind: "claims", paths: ["pages/login.txt"] }],
			]);
			held = false;
			await harness.session.invokeExtension(CODING_AGENT_SWARM_RESUME_AFTER_RESTART, { decision: "continue" });
			await harness.until(() => harness.posts.some((post) => JSON.stringify(post).includes("DONE-home")), "@home");
			expect(await readFile(join(harness.workspace, "pages", "home.txt"), "utf8")).toBe("late-own\n");
		},
	);
});
