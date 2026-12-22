import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	assistantTurns,
	contextText,
	createSwarmHarness,
	lastMessage,
	messageText,
	type Script,
	SWARM,
	type SwarmHarness,
	type SwarmHarnessOptions,
} from "./swarm-harness.js";

const canRunSeatbelt = process.platform === "darwin" && existsSync("/usr/bin/sandbox-exec");

interface ToolStep {
	readonly name: string;
	readonly arguments: Record<string, unknown>;
}

interface WorkerSpec {
	readonly name: string;
	readonly kind: "general" | "readonly" | "verifier";
	readonly steps: readonly ToolStep[];
	/** Spawned once this worker has finished. */
	readonly after?: string;
}

/**
 * The coordinator spawns each worker (in turn when `after` says so); each worker makes its steps one
 * tool call per model call, and every tool result it sees is recorded under its name.
 */
function stepScript(
	workers: readonly WorkerSpec[],
	results: Map<string, string[]>,
	coordinatorStep?: ToolStep,
): Script {
	const spawned = new Set<string>();
	let coordinatorStepTaken = false;
	return ({ speaker, context }) => {
		if (speaker.kind === "worker") {
			const turn = assistantTurns(context);
			const steps = workers.find(({ name }) => name === speaker.name)?.steps ?? [];
			if (turn > 0 && turn <= steps.length) {
				const seen = results.get(speaker.name) ?? [];
				seen[turn - 1] = messageText(lastMessage(context) ?? { role: "user", content: "", timestamp: 0 });
				results.set(speaker.name, seen);
			}
			const step = steps[turn];
			if (step) return { toolCalls: [{ id: `${speaker.name}-${turn}`, ...step }] };
			return { text: `DONE-${speaker.name}` };
		}
		const text = contextText(context);
		if (coordinatorStep && coordinatorStepTaken && lastMessage(context)?.role === "toolResult") {
			results.set("coordinator", [messageText(lastMessage(context) ?? { role: "user", content: "", timestamp: 0 })]);
		}
		const ready = workers.filter(
			({ name, after }) => !spawned.has(name) && (!after || text.includes(`DONE-${after}`)),
		);
		if (ready.length > 0) {
			for (const { name } of ready) spawned.add(name);
			return {
				toolCalls: [
					{
						id: `spawn-${ready.map(({ name }) => name).join("-")}`,
						name: "swarm_spawn",
						arguments: {
							goal: "Ship it",
							workers: ready.map(({ name, kind }) => ({ name, kind, brief: `Do the ${name} steps.` })),
						},
					},
				],
			};
		}
		if (coordinatorStep && !coordinatorStepTaken) {
			coordinatorStepTaken = true;
			return { toolCalls: [{ id: "coordinator-step", ...coordinatorStep }] };
		}
		return { text: "Waiting for the workers." };
	};
}

function bash(command: string): ToolStep {
	return { name: "bash", arguments: { command } };
}

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	vi.unstubAllEnvs();
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

async function runSteps(
	workers: readonly WorkerSpec[],
	options: {
		readonly withoutHost?: boolean;
		readonly pluginRuntime?: SwarmHarnessOptions["pluginRuntime"];
		readonly executionMode?: "sandbox" | "full-access";
		readonly dangerousCommandFlags?: readonly string[];
		readonly sandboxReadOnlyPaths?: readonly string[];
		readonly coordinatorStep?: ToolStep;
		readonly beforePrompt?: (harness: SwarmHarness) => Promise<void>;
	} = {},
): Promise<{ readonly harness: SwarmHarness; readonly results: Map<string, string[]> }> {
	const results = new Map<string, string[]>();
	const harness = await createSwarmHarness({
		script: stepScript(workers, results, options.coordinatorStep),
		swarm: {
			...SWARM,
			dangerousCommandFlags: options.dangerousCommandFlags ?? [],
			...(options.sandboxReadOnlyPaths ? { sandboxReadOnlyPaths: options.sandboxReadOnlyPaths } : {}),
		},
		...(options.withoutHost ? { withoutHost: true } : {}),
		...(options.pluginRuntime ? { pluginRuntime: options.pluginRuntime } : {}),
		...(options.executionMode ? { executionMode: options.executionMode } : {}),
	});
	harnesses.push(harness);
	await options.beforePrompt?.(harness);
	await harness.session.prompt("Run the steps.");
	await harness.until(
		() =>
			workers.every(
				({ name, steps }) => (results.get(name)?.filter((r) => r !== undefined).length ?? 0) === steps.length,
			) &&
			(!options.coordinatorStep || results.has("coordinator")),
		"every step to run",
		30_000,
	);
	return { harness, results };
}

describe("a worker under write claims", () => {
	it("writes only what it claimed, and cannot claim what another worker holds", { timeout: 60_000 }, async () => {
		const { harness, results } = await runSteps(
			[
				{
					name: "alpha",
					kind: "general",
					steps: [
						{ name: "write", arguments: { path: "src/a.txt", content: "unclaimed\n" } },
						{ name: "swarm_claim", arguments: { paths: ["src"] } },
						{ name: "write", arguments: { path: "src/a.txt", content: "claimed\n" } },
						{ name: "edit", arguments: { path: "README.md", edits: [{ oldText: "seed", newText: "x" }] } },
					],
				},
				{
					name: "beta",
					kind: "general",
					after: "alpha",
					steps: [{ name: "swarm_claim", arguments: { paths: ["src/b.txt"] } }],
				},
			],
			{ withoutHost: true },
		);

		const [unclaimed, claimed, written, edited] = results.get("alpha") ?? [];
		expect(unclaimed).toContain("not inside your write claims");
		expect(claimed).toContain("Claimed src");
		expect(written).not.toContain("not inside your write claims");
		expect(edited).toContain("not inside your write claims");
		expect(await readFile(join(harness.workspace, "src", "a.txt"), "utf8")).toBe("claimed\n");
		expect(await readFile(join(harness.workspace, "README.md"), "utf8")).toBe("seed\n");
		expect(results.get("beta")?.[0]).toContain("claimed by @alpha");
	});

	it.skipIf(!canRunSeatbelt)(
		"in sandbox mode, its commands write only inside its claims",
		{ timeout: 60_000 },
		async () => {
			const { harness, results } = await runSteps(
				[
					{
						name: "alpha",
						kind: "general",
						steps: [
							{ name: "swarm_claim", arguments: { paths: ["out"] } },
							bash("mkdir -p out && echo in > out/f.txt && echo out > stray.txt"),
						],
					},
				],
				{
					withoutHost: true,
					executionMode: "sandbox",
					// The workspace lives under the system temp directory, which the sandbox keeps writable.
					beforePrompt: async ({ root }) => {
						await mkdir(join(root, "systmp"));
						vi.stubEnv("TMPDIR", join(root, "systmp"));
					},
				},
			);

			expect(results.get("alpha")?.[1]).toContain("Operation not permitted");
			expect(await readFile(join(harness.workspace, "out", "f.txt"), "utf8")).toBe("in\n");
			expect(existsSync(join(harness.workspace, "stray.txt"))).toBe(false);
		},
	);
});

describe("read-only workers and verifiers", () => {
	it("read the web through the Web Access plugin and get no other plugin tool", { timeout: 60_000 }, async () => {
		const contribution = (name: string) => ({
			pluginId: "web-access",
			id: name,
			name,
			description: name,
			parameters: { type: "object", properties: {} },
			handlerId: name,
			scope_use: ["project" as const],
		});
		const invoked: string[] = [];
		const { harness, results } = await runSteps(
			[
				{ name: "reader", kind: "readonly", steps: [{ name: "web_search", arguments: { query: "x" } }] },
				{ name: "checker", kind: "verifier", steps: [{ name: "web_fetch", arguments: { url: "https://a.test" } }] },
			],
			{
				pluginRuntime: {
					readAgentPlugins: () => ({
						toolContributions: [
							contribution("web_search"),
							contribution("web_fetch"),
							contribution("publish_page"),
						],
					}),
					invokeTool: async ({ toolName }) => {
						invoked.push(toolName);
						return { value: `RESULT-${toolName}`, effects: [] };
					},
				},
			},
		);

		expect(results.get("reader")?.[0]).toContain("RESULT-web_search");
		expect(results.get("checker")?.[0]).toContain("RESULT-web_fetch");
		expect([...invoked].sort()).toEqual(["web_fetch", "web_search"]);
		for (const call of harness.calls) {
			if (call.speaker.kind === "worker") expect(call.toolNames).not.toContain("publish_page");
		}
	});

	it("run read-only commands and are refused anything that writes", { timeout: 60_000 }, async () => {
		const { harness, results } = await runSteps([
			{ name: "reader", kind: "readonly", steps: [bash("ls"), bash("touch made.txt")] },
			{ name: "checker", kind: "verifier", steps: [bash("git log --oneline"), bash("rm README.md")] },
		]);

		const [listed, touched] = results.get("reader") ?? [];
		expect(listed).toContain("README.md");
		expect(touched).toContain("read-only swarm worker");
		const [logged, removed] = results.get("checker") ?? [];
		expect(logged).toContain("seed");
		expect(removed).toContain("read-only swarm worker");
		expect(existsSync(join(harness.workspace, "made.txt"))).toBe(false);
		expect(existsSync(join(harness.workspace, "README.md"))).toBe(true);
	});
});

describe("dangerous command flags", () => {
	const flags = ["--skip-checks"];

	it(
		"are refused in full-access mode, matched as whole arguments, for workers and the coordinator",
		{
			timeout: 60_000,
		},
		async () => {
			const { results } = await runSteps(
				[
					{
						name: "alpha",
						kind: "general",
						steps: [
							bash("echo kept --skip-checks-later"),
							bash('echo "--skip-checks"'),
							bash("echo x --skip-checks=1"),
						],
					},
				],
				{ executionMode: "full-access", dangerousCommandFlags: flags, coordinatorStep: bash("ls --skip-checks") },
			);

			const [similar, quoted, valued] = results.get("alpha") ?? [];
			// Only the gate is under test: the command ran (its output can come back empty under load).
			expect(similar).toBeDefined();
			expect(similar).not.toContain("sandbox mode");
			expect(quoted).toContain("sandbox mode");
			expect(valued).toContain("sandbox mode");
			expect(results.get("coordinator")?.[0]).toContain("--skip-checks");
			expect(results.get("coordinator")?.[0]).toContain("sandbox mode");
		},
	);

	it.skipIf(!canRunSeatbelt)("are left to the OS sandbox in sandbox mode", { timeout: 60_000 }, async () => {
		const { results } = await runSteps(
			[{ name: "alpha", kind: "general", steps: [bash("echo ran --skip-checks")] }],
			{ executionMode: "sandbox", dangerousCommandFlags: flags },
		);

		expect(results.get("alpha")?.[0]).toContain("ran --skip-checks");
	});
});

describe.skipIf(!canRunSeatbelt)("paths the user lets sandboxed commands read", () => {
	it("show under the sandbox's home for a worker's commands, and stay read-only", { timeout: 60_000 }, async () => {
		const { harness, results } = await runSteps(
			[
				{
					name: "alpha",
					kind: "general",
					steps: [bash('cat "$HOME/.tool-login/token"'), bash('echo changed > "$HOME/.tool-login/token"')],
				},
			],
			{
				executionMode: "sandbox",
				sandboxReadOnlyPaths: ["~/.tool-login"],
				beforePrompt: async ({ root }) => {
					const home = join(root, "home");
					await mkdir(join(home, ".tool-login"), { recursive: true });
					await writeFile(join(home, ".tool-login", "token"), "logged-in");
					vi.stubEnv("HOME", home);
				},
			},
		);

		const [read, written] = results.get("alpha") ?? [];
		expect(read).toContain("logged-in");
		expect(written).toContain("Operation not permitted");
		expect(await readFile(join(harness.root, "home", ".tool-login", "token"), "utf8")).toBe("logged-in");
	});
});

describe("a verifier", () => {
	/**
	 * @alpha and @beta each write a file; then @check runs a command in the coordinator's directory
	 * (refused, with the copies named), runs checks inside both copies, writes a build file into
	 * @alpha's copy, tries to write outside, and passes both. The coordinator lands both.
	 */
	async function verifyAndLand(executionMode: "sandbox" | "full-access") {
		const seen: string[] = [];
		const landed: string[] = [];
		let copies: Record<string, string> = {};
		let workspace = "";
		const script: Script = ({ speaker, context }) => {
			const text = contextText(context);
			const turn = assistantTurns(context);
			if (speaker.kind === "worker" && speaker.name !== "check") {
				if (turn === 0) {
					return {
						toolCalls: [
							{
								id: `w-${speaker.name}`,
								name: "write",
								arguments: { path: `${speaker.name}.txt`, content: speaker.name },
							},
						],
					};
				}
				return { text: `DONE-${speaker.name}` };
			}
			if (speaker.kind === "worker") {
				if (turn > 0)
					seen[turn - 1] = messageText(lastMessage(context) ?? { role: "user", content: "", timestamp: 0 });
				if (turn === 1)
					copies = Object.fromEntries([...(seen[0] ?? "").matchAll(/@(\w+): (\S+)/g)].map((m) => [m[1], m[2]]));
				const steps = [
					"sh -c 'exit 0'",
					`cd ${copies.alpha} && test -f alpha.txt && echo ALPHA-PASS && echo built > build.txt`,
					`cd ${copies.beta} && cat beta.txt && echo BETA-PASS`,
					`cd ${copies.beta} && echo stray > ${join(workspace, "stray.txt")}`,
				];
				const step = steps[turn];
				if (step) return { toolCalls: [{ id: `check-${turn}`, name: "bash", arguments: { command: step } }] };
				return { text: "@alpha and @beta pass their checks." };
			}
			if (!text.includes("Spawned @alpha")) {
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
			if (text.includes("DONE-alpha") && text.includes("DONE-beta") && !text.includes("Spawned @check")) {
				return {
					toolCalls: [
						{
							id: "spawn-check",
							name: "swarm_spawn",
							arguments: {
								goal: "Ship it",
								workers: [{ name: "check", kind: "verifier", brief: "Check alpha and beta." }],
							},
						},
					],
				};
			}
			if (text.includes("pass their checks") && landed.length === 0) {
				landed.push("alpha", "beta");
				return {
					toolCalls: landed.map((name) => ({
						id: `land-${name}`,
						name: "swarm_land",
						arguments: { worker: name },
					})),
				};
			}
			return { text: "Waiting." };
		};
		const harness = await createSwarmHarness({ script, executionMode });
		harnesses.push(harness);
		workspace = harness.workspace;
		if (executionMode === "sandbox") {
			// The workspace and copies live under the system temp directory, which the sandbox keeps writable.
			await mkdir(join(harness.root, "systmp"));
			vi.stubEnv("TMPDIR", join(harness.root, "systmp"));
		}
		await harness.session.prompt("Build, check, land.");
		await harness.until(() => (harness.latestView()?.landings.length ?? 0) === 2, "both landings", 45_000);
		return { harness, seen, copies };
	}

	it(
		"runs any command inside a worker's copy, and its changes there void its own verdict",
		{ timeout: 60_000 },
		async () => {
			const { harness, seen, copies } = await verifyAndLand("full-access");
			const [refused, alpha, beta] = seen;
			expect(refused).toContain("read-only swarm worker");
			expect(refused).toContain(`@alpha: ${copies.alpha}`);
			expect(alpha).toContain("ALPHA-PASS");
			expect(beta).toContain("BETA-PASS");
			expect(await readFile(join(copies.alpha ?? "", "build.txt"), "utf8")).toBe("built\n");

			const landings = harness.latestView()?.landings ?? [];
			const verdict = (name: string) =>
				landings.find((landing) => landing.kind === "landed" && landing.member === name);
			// @check judged @beta's copy as it stands; it changed @alpha's after judging it.
			expect(verdict("beta")).toMatchObject({ verified: true });
			expect(verdict("alpha")).toMatchObject({ verified: false });
		},
	);

	it.skipIf(!canRunSeatbelt)(
		"in sandbox mode writes only the copy its command runs in",
		{ timeout: 60_000 },
		async () => {
			const { harness, seen, copies } = await verifyAndLand("sandbox");
			expect(seen[1]).toContain("ALPHA-PASS");
			expect(await readFile(join(copies.alpha ?? "", "build.txt"), "utf8")).toBe("built\n");
			expect(seen[3]).toContain("Operation not permitted");
			expect(existsSync(join(harness.workspace, "stray.txt"))).toBe(false);
		},
	);
});
