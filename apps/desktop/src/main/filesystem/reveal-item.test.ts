import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { revealItemInFolder } from "./reveal-item.js";

describe("revealItemInFolder", () => {
	let directory: string;
	let revealed: string[];

	beforeEach(async () => {
		directory = await mkdtemp(join(tmpdir(), "vetta-reveal-"));
		revealed = [];
	});
	afterEach(() => rm(directory, { recursive: true, force: true }));

	it("reveals an existing file that belongs to no opened project", async () => {
		const file = join(directory, "自查报告模板.docx");
		await writeFile(file, "x");
		expect(await revealItemInFolder(file, (path) => revealed.push(path))).toBe(true);
		expect(revealed).toEqual([file]);
	});

	it("reports a missing file without asking the system to reveal it", async () => {
		expect(await revealItemInFolder(join(directory, "gone.docx"), (path) => revealed.push(path))).toBe(false);
		expect(revealed).toEqual([]);
	});
});
