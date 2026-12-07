import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { createDesktopImageTextRecognizer } from "../../src/coding/host/desktop-image-text-recognizer.js";
import type { DesktopCommandPort, DesktopCommandResult } from "../../src/coding/shared/desktop-command.js";

const IMAGE = { type: "image", data: Buffer.from("png-bytes").toString("base64"), mimeType: "image/png" } as const;

function document(text: string): string {
	return JSON.stringify({
		version: 1,
		meta: {},
		pages: [{ page: 1, text, source: "ocr", width: 1, height: 1 }],
	});
}

function harness(
	run: (args: readonly string[]) => Promise<DesktopCommandResult> | DesktopCommandResult,
	locate?: () => Promise<{ path: string }>,
) {
	const seen: { input?: string; output?: string; inputBytes?: string } = {};
	const desktop: DesktopCommandPort = {
		locate: locate ?? (async () => ({ path: "/vetta" })),
		async run(_exe, args) {
			seen.input = args[1];
			seen.output = args[3];
			seen.inputBytes = (await readFile(args[1] as string)).toString();
			return run(args);
		},
	};
	return { desktop, seen };
}

describe("desktop image text recognizer", () => {
	it("writes the image, parses the OCR document and removes temp files", async () => {
		const { desktop, seen } = harness(async (args) => {
			await writeFile(args[3] as string, document(" hello \n"));
			return { code: 0, stdout: JSON.stringify({ ok: true, output: args[3] }), stderr: "" };
		});

		const result = await createDesktopImageTextRecognizer({ desktop }).recognize(IMAGE, new AbortController().signal);

		expect(result).toEqual({ kind: "text", text: "hello" });
		expect(seen.inputBytes).toBe("png-bytes");
		expect(existsSync(seen.input as string)).toBe(false);
		expect(existsSync(seen.output as string)).toBe(false);
	});

	it("reports unavailable when the desktop executable cannot be located", async () => {
		const { desktop } = harness(
			() => ({ code: 0, stdout: "", stderr: "" }),
			async () => {
				throw new Error("Vetta Desktop executable not found");
			},
		);
		const result = await createDesktopImageTextRecognizer({ desktop }).recognize(IMAGE, new AbortController().signal);
		expect(result).toEqual({ kind: "unavailable", reason: "Vetta Desktop executable not found" });
	});

	it("reports unavailable for a non-ok response and cleans up", async () => {
		const { desktop, seen } = harness(() => ({
			code: 1,
			stdout: JSON.stringify({ ok: false, error: { message: "engine crashed" } }),
			stderr: "",
		}));
		const result = await createDesktopImageTextRecognizer({ desktop }).recognize(IMAGE, new AbortController().signal);
		expect(result).toEqual({ kind: "unavailable", reason: "engine crashed" });
		expect(existsSync(seen.input as string)).toBe(false);
	});

	it("reports unavailable on timeout and cleans up", async () => {
		const { desktop, seen } = harness(() => Promise.reject(new Error("Process timed out after 5ms")));
		const result = await createDesktopImageTextRecognizer({ desktop, timeoutMs: 5 }).recognize(
			IMAGE,
			new AbortController().signal,
		);
		expect(result).toEqual({ kind: "unavailable", reason: "Process timed out after 5ms" });
		expect(existsSync(seen.input as string)).toBe(false);
	});

	it("rethrows cancellation instead of reporting unavailable", async () => {
		const controller = new AbortController();
		const { desktop, seen } = harness(() => {
			controller.abort(new Error("cancelled"));
			return Promise.reject(new Error("Desktop command aborted"));
		});
		await expect(createDesktopImageTextRecognizer({ desktop }).recognize(IMAGE, controller.signal)).rejects.toThrow(
			"cancelled",
		);
		expect(existsSync(seen.input as string)).toBe(false);
	});
});
