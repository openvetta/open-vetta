import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Api, Model } from "@vetta/ai";
import { afterEach, describe, expect, it } from "vitest";
import { describeUnknownWorkerModel } from "../../../src/composition/swarm/worker-models.js";
import {
	createSwarmHarness,
	lastMessage,
	MODEL,
	messageText,
	type Script,
	SWARM,
	type SwarmHarness,
} from "./swarm-harness.js";

const FAST: Model<Api> = { ...MODEL, id: "fast-model", name: "Fast Model", provider: "other" };
const DEEP: Model<Api> = { ...MODEL, id: "deep-model", name: "Deep Model", provider: "other" };

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

type SpawnWorker = { readonly name: string; readonly kind: string; readonly brief: string; readonly model?: string };

/** The coordinator calls `swarm_spawn` once per entry of `attempts`, records each result, then waits. */
function spawnAttempts(attempts: readonly (readonly SpawnWorker[])[], results: string[]): Script {
	return ({ speaker, context }) => {
		if (speaker.kind === "worker") return { text: `DONE-${speaker.name}` };
		const last = lastMessage(context);
		if (last?.role === "toolResult") results.push(messageText(last));
		const next = attempts[results.length];
		if (!next || (last?.role !== "toolResult" && results.length > 0)) return { text: "Waiting for the workers." };
		return {
			toolCalls: [
				{ id: `spawn-${results.length}`, name: "swarm_spawn", arguments: { goal: "Ship it", workers: next } },
			],
		};
	};
}

function workerModel(harness: SwarmHarness, name: string): string | undefined {
	return harness.calls.find(({ speaker }) => speaker.kind === "worker" && speaker.name === name)?.model;
}

async function copyIds(harness: SwarmHarness): Promise<string[]> {
	return readdir(join(harness.root, "copies")).catch(() => []);
}

describe("the model a swarm worker runs on", () => {
	it("is the one the coordinator names, as provider/id or a bare id", { timeout: 30_000 }, async () => {
		const results: string[] = [];
		const harness = await createSwarmHarness({
			extraModels: [FAST],
			script: spawnAttempts(
				[
					[
						{ name: "alpha", kind: "readonly", brief: "Read the README.", model: "other/fast-model" },
						{ name: "beta", kind: "readonly", brief: "Read the README.", model: "fast-model" },
					],
				],
				results,
			),
		});
		harnesses.push(harness);

		await harness.session.prompt("Read it twice.");
		await harness.until(
			() => workerModel(harness, "alpha") !== undefined && workerModel(harness, "beta") !== undefined,
			"both workers to make a model call",
		);

		expect(workerModel(harness, "alpha")).toBe("other/fast-model");
		expect(workerModel(harness, "beta")).toBe("other/fast-model");
		expect(harness.calls[0]?.model).toBe("test/scripted-model");
		const members = harness.latestView()?.members ?? [];
		expect(members.map(({ name, model }) => [name, model])).toEqual([
			["alpha", "other/fast-model"],
			["beta", "other/fast-model"],
		]);
	});

	it(
		"fails the whole spawn when one named model is unknown, listing the available ones, and leaves nothing behind",
		{ timeout: 30_000 },
		async () => {
			const results: string[] = [];
			const harness = await createSwarmHarness({
				extraModels: [FAST],
				script: spawnAttempts(
					[
						[
							{ name: "alpha", kind: "general", brief: "Edit the README.", model: "other/fast-model" },
							{ name: "beta", kind: "general", brief: "Edit the README.", model: "ghost/nope" },
						],
						[{ name: "beta", kind: "general", brief: "Edit the README.", model: "other/fast-model" }],
					],
					results,
				),
			});
			harnesses.push(harness);

			await harness.session.prompt("Edit it.");
			await harness.until(() => results.length >= 2, "the second spawn result");
			await harness.until(() => workerModel(harness, "beta") !== undefined, "the respawned worker to run");

			expect(results[0]).toContain('No model "ghost/nope" is available to workers, so no worker was spawned.');
			expect(results[0]).toContain("Available models (2): test/scripted-model, other/fast-model.");
			// The second attempt, with the model fixed, starts only beta: alpha from the failed call never existed.
			expect(harness.latestView()?.members.map(({ name }) => name)).toEqual(["beta"]);
			expect(harness.calls.some(({ speaker }) => speaker.kind === "worker" && speaker.name === "alpha")).toBe(false);
			const copies = await copyIds(harness);
			expect(copies).toHaveLength(1);
			expect(copies[0]).toMatch(/-beta$/);
			expect(workerModel(harness, "beta")).toBe("other/fast-model");
		},
	);
});

describe("a worker the coordinator names no model for", () => {
	const twoWorkers: readonly SpawnWorker[] = [
		{ name: "alpha", kind: "readonly", brief: "Read the README." },
		{ name: "beta", kind: "readonly", brief: "Read the README.", model: "other/deep-model" },
	];

	async function spawnTwo(workerDefaultModel: string | null): Promise<SwarmHarness> {
		const results: string[] = [];
		const harness = await createSwarmHarness({
			extraModels: [FAST, DEEP],
			swarm: { ...SWARM, workerDefaultModel },
			script: spawnAttempts([twoWorkers], results),
		});
		harnesses.push(harness);
		await harness.session.prompt("Read it twice.");
		await harness.until(
			() => workerModel(harness, "alpha") !== undefined && workerModel(harness, "beta") !== undefined,
			"both workers to make a model call",
		);
		return harness;
	}

	function viewModels(harness: SwarmHarness): (string | null)[][] {
		return (harness.latestView()?.members ?? []).map(({ name, model }) => [name, model]);
	}

	it(
		"runs on the default worker model from settings, while a named model still wins",
		{ timeout: 30_000 },
		async () => {
			const harness = await spawnTwo("other/fast-model");

			expect(workerModel(harness, "alpha")).toBe("other/fast-model");
			expect(workerModel(harness, "beta")).toBe("other/deep-model");
			expect(viewModels(harness)).toEqual([
				["alpha", "other/fast-model"],
				["beta", "other/deep-model"],
			]);
		},
	);

	it("runs on the coordinator's model when no default is set", { timeout: 30_000 }, async () => {
		const harness = await spawnTwo(null);

		expect(workerModel(harness, "alpha")).toBe("test/scripted-model");
		expect(viewModels(harness)).toEqual([
			["alpha", "test/scripted-model"],
			["beta", "other/deep-model"],
		]);
	});

	it(
		"runs on the coordinator's model when the default is no longer available, without failing the spawn",
		{ timeout: 30_000 },
		async () => {
			const harness = await spawnTwo("gone/removed-model");

			expect(workerModel(harness, "alpha")).toBe("test/scripted-model");
			expect(viewModels(harness)).toEqual([
				["alpha", "test/scripted-model"],
				["beta", "other/deep-model"],
			]);
		},
	);
});

describe("the unknown-model error", () => {
	it("lists every model when there are few, and only the first 40 with the total when there are many", () => {
		const many = Array.from({ length: 45 }, (_, index) => ({ ...MODEL, provider: "p", id: `m${index}` }));

		const few = describeUnknownWorkerModel("x", [MODEL, FAST]);
		const long = describeUnknownWorkerModel("x", many);

		expect(few).toContain("Available models (2): test/scripted-model, other/fast-model.");
		expect(long).toContain("Available models (40 of 45): p/m0, p/m1,");
		expect(long).toContain("p/m39.");
		expect(long).not.toContain("p/m40");
		expect(describeUnknownWorkerModel("x", [])).toContain("Leave model out");
	});
});
