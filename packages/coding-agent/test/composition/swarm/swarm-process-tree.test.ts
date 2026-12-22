import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CODING_AGENT_WORK_STOP_ALL } from "../../../src/execution/background/background-work-session-extension-contract.js";
import {
	assistantTurns,
	contextText,
	createSwarmHarness,
	lastMessage,
	type ModelCall,
	type ScriptedTurn,
	type SwarmHarness,
} from "./swarm-harness.js";

/**
 * What core-model.md「外部 agent」promises a worker that drives an external CLI: a background command
 * wakes it when it ends and keeps it waiting meanwhile, and stopping the worker ends every process
 * it started, grandchildren included.
 */
const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

/** Stands in for an external CLI: it starts a child that starts a grandchild, and all three run on. */
const FORKING_CLI = `
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
const [role, out] = process.argv.slice(2);
appendFileSync(out, process.pid + "\\n");
const next = role === "parent" ? "child" : role === "child" ? "grandchild" : undefined;
if (next) spawn(process.execPath, [process.argv[1], next, out], { stdio: "ignore" });
setInterval(() => {}, 1000);
`;

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

async function readPids(file: string): Promise<number[]> {
	const text = await readFile(file, "utf8").catch(() => "");
	return text.split("\n").filter(Boolean).map(Number);
}

function member(harness: SwarmHarness, name: string) {
	return harness.latestView()?.members.find((entry) => entry.name === name);
}

/** The coordinator spawns @alpha, may then run `coordinatorStep` once, and otherwise waits. */
function swarmScript(worker: (call: ModelCall) => ScriptedTurn, coordinatorStep?: () => ScriptedTurn | undefined) {
	let spawned = false;
	return (call: ModelCall): ScriptedTurn => {
		if (call.speaker.kind === "worker") return worker(call);
		if (!spawned) {
			spawned = true;
			return {
				toolCalls: [
					{
						id: "spawn",
						name: "swarm_spawn",
						arguments: {
							goal: "Ship it",
							workers: [{ name: "alpha", kind: "general", brief: "Drive the external tool." }],
						},
					},
				],
			};
		}
		if (lastMessage(call.context)?.role === "toolResult") return { text: "Waiting for the workers." };
		return coordinatorStep?.() ?? { text: "Waiting for the workers." };
	};
}

/** @alpha starts the forking CLI (in the background unless `foreground`), then reports it started. */
function startsForkingCli(command: string, background: boolean) {
	return (call: ModelCall): ScriptedTurn => {
		if (assistantTurns(call.context) === 0) {
			return {
				toolCalls: [
					{ id: "cli", name: "bash", arguments: { command, ...(background ? { run_in_background: true } : {}) } },
				],
			};
		}
		return { text: "The tool is running." };
	};
}

async function startTree(options: { readonly background: boolean }) {
	let removeNow = false;
	let root = "";
	const runTool = (call: ModelCall) => {
		const command = `node ${JSON.stringify(join(root, "tree.mjs"))} parent ${JSON.stringify(join(root, "pids.txt"))}`;
		return startsForkingCli(command, options.background)(call);
	};
	const harness = await createSwarmHarness({
		executionMode: "full-access",
		script: swarmScript(runTool, () => {
			if (!removeNow) return undefined;
			removeNow = false;
			return {
				toolCalls: [{ id: "remove", name: "swarm_remove", arguments: { worker: "alpha", changes: "discard" } }],
			};
		}),
	});
	harnesses.push(harness);
	root = harness.root;
	await writeFile(join(root, "tree.mjs"), FORKING_CLI);
	return {
		harness,
		pidsFile: join(root, "pids.txt"),
		requestRemoval: () => {
			removeNow = true;
		},
	};
}

/** Polls the pid file until the whole tree has started. */
async function waitForTree(file: string): Promise<number[]> {
	for (let attempt = 0; attempt < 200; attempt += 1) {
		const pids = await readPids(file);
		if (pids.length === 3) return pids;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`The forking tool did not start three processes: ${await readPids(file)}`);
}

describe("a worker's processes", () => {
	for (const background of [false, true]) {
		it(
			`all end when the user stops the swarm while a ${background ? "background" : "foreground"} tool runs`,
			{ timeout: 30_000 },
			async () => {
				const { harness, pidsFile } = await startTree({ background });
				await harness.session.prompt("Run the tool.");
				const pids = await waitForTree(pidsFile);
				expect(pids.every(alive)).toBe(true);

				await harness.session.invokeExtension(CODING_AGENT_WORK_STOP_ALL, undefined);
				await harness.until(() => harness.latestView()?.phase.kind === "paused", "the pause");
				await harness.until(() => pids.every((pid) => !alive(pid)), "every process to end", 10_000);
				expect(member(harness, "alpha")?.state.kind).toBe("paused");
			},
		);
	}

	it("all end when the coordinator retires a worker waiting on its background tool", { timeout: 30_000 }, async () => {
		const { harness, pidsFile, requestRemoval } = await startTree({ background: true });
		await harness.session.prompt("Run the tool.");
		const pids = await waitForTree(pidsFile);
		await harness.until(() => member(harness, "alpha")?.state.kind === "waiting", "@alpha to wait on its tool");
		await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");

		requestRemoval();
		await harness.session.prompt("Retire @alpha.");
		await harness.until(
			() => member(harness, "alpha")?.state.kind === "retired" || harness.swarmEnded(),
			"the retirement",
		);
		await harness.until(() => pids.every((pid) => !alive(pid)), "every process to end", 10_000);
	});
});

describe("a worker's background command", () => {
	it("keeps the worker waiting while it runs, then wakes it with the result", { timeout: 30_000 }, async () => {
		const harness = await createSwarmHarness({
			script: swarmScript((call) => {
				const text = contextText(call.context);
				if (text.includes("BUILD-OK") && assistantTurns(call.context) >= 2)
					return { text: "DONE-alpha: the build passed." };
				if (assistantTurns(call.context) === 0) {
					return {
						toolCalls: [
							{
								id: "build",
								name: "bash",
								arguments: { command: "sleep 1.5; echo BUILD-OK", run_in_background: true },
							},
						],
					};
				}
				return { text: "The build is running." };
			}),
		});
		harnesses.push(harness);

		await harness.session.prompt("Build it.");
		expect(harness.latestView()?.mayExcludeExternalCost).toBe(false);
		await harness.until(() => member(harness, "alpha")?.state.kind === "waiting", "@alpha to wait on its build");
		// A background command may run an external agent, whose spend the swarm cannot see.
		await harness.until(() => harness.latestView()?.mayExcludeExternalCost === true, "the external cost flag");
		expect(member(harness, "alpha")?.state).toMatchObject({ kind: "waiting", wait: { kind: "background-command" } });

		await harness.until(
			() =>
				harness.calls.some(
					({ speaker, context }) => speaker.kind === "worker" && contextText(context).includes("BUILD-OK"),
				),
			"@alpha to be woken with the build output",
		);
		await harness.until(
			() =>
				harness.calls.some(
					({ speaker, context }) => speaker.kind === "coordinator" && contextText(context).includes("DONE-alpha"),
				),
			"the coordinator to get @alpha's report",
		);
		await harness.until(() => member(harness, "alpha")?.state.kind === "idle", "@alpha to stand by");
		const workerTurns = harness.calls.filter(({ speaker }) => speaker.kind === "worker").length;
		expect(workerTurns).toBe(3);
	});
});
