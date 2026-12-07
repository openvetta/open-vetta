import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseOcrCliCommand } from "./ocr-command.js";

describe("parseOcrCliCommand --render-scanned", () => {
	it("carries the resolved image directory for the render-only PDF mode", () => {
		const command = parseOcrCliCommand([
			"vetta",
			"--ocr-pdf",
			"/tmp/a.pdf",
			"--output",
			"/tmp/out.json",
			"--pages",
			"1-3",
			"--render-scanned",
			"/tmp/imgs",
		]);
		expect(command).toMatchObject({
			type: "ocr-pdf",
			pages: "1-3",
			preferTextLayer: true,
			renderScannedDir: resolve("/tmp/imgs"),
		});
	});

	it("keeps OCR behaviour when the flag is absent", () => {
		const command = parseOcrCliCommand(["vetta", "--ocr-pdf", "/tmp/a.pdf", "--output", "/tmp/out.json"]);
		expect(command).toMatchObject({ type: "ocr-pdf" });
		expect(command && "renderScannedDir" in command).toBe(false);
	});

	it("rejects a missing directory and the no-text-layer combination", () => {
		expect(
			parseOcrCliCommand(["vetta", "--ocr-pdf", "a.pdf", "--output", "o.json", "--render-scanned"]),
		).toMatchObject({
			type: "error",
			code: "ARGUMENT_ERROR",
		});
		expect(
			parseOcrCliCommand([
				"vetta",
				"--ocr-pdf",
				"a.pdf",
				"--output",
				"o.json",
				"--render-scanned",
				"d",
				"--no-text-layer",
			]),
		).toMatchObject({ type: "error", exitCode: 2 });
	});

	it("is not accepted by the image command", () => {
		expect(
			parseOcrCliCommand(["vetta", "--ocr-img", "a.png", "--output", "o.json", "--render-scanned", "d"]),
		).toMatchObject({ type: "error" });
	});
});
