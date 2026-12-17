import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("invariant 8: the swarm's session runtime names no external agent", () => {
	it("has no external agent's name or permission-skipping flag anywhere in its source", () => {
		const root = fileURLToPath(new URL("../../../src/composition/swarm", import.meta.url));
		const files = (dir: string): string[] =>
			readdirSync(dir).flatMap((entry) => {
				const path = join(dir, entry);
				return statSync(path).isDirectory() ? files(path) : [path];
			});
		const forbidden = /claude|codex|gemini|\bagy\b|\bpi\b|dangerously|--yolo/i;
		const hits = files(root).filter((file) => forbidden.test(readFileSync(file, "utf8")));
		expect(hits).toEqual([]);
	});
});
