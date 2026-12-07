import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import nodePath from "node:path";
import type { ImageTextRecognition, ImageTextRecognizer } from "@vetta/runtime-tools";
import {
	type AsyncExecutionGate,
	DesktopCommandAbortedError,
	type DesktopCommandPort,
} from "../shared/desktop-command.js";
import { parseOcrDesktopResponse, parseOcrJsonDocument } from "../shared/ocr-document.js";
import { getNodeVettaDesktopCommandPort } from "./vetta-desktop-command-port.js";

export interface DesktopImageTextRecognizerOptions {
	readonly desktop: DesktopCommandPort;
	/** OCR 并发闸门；缺省不限制。 */
	readonly gate?: AsyncExecutionGate;
	readonly tempDir?: string;
	readonly timeoutMs?: number;
}

const OCR_TIMEOUT_MS = 5 * 60 * 1000;
const EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
	"image/png": ".png",
	"image/jpeg": ".jpg",
	"image/jpg": ".jpg",
	"image/webp": ".webp",
	"image/gif": ".gif",
	"image/bmp": ".bmp",
};

/** 经 Vetta Desktop 的 `--ocr-img` 识别图片字节；任何失败都归为 `unavailable`，取消则抛出。 */
export function createDesktopImageTextRecognizer(options: DesktopImageTextRecognizerOptions): ImageTextRecognizer {
	const run = <T>(operation: () => Promise<T>): Promise<T> =>
		options.gate ? options.gate.run(operation) : operation();
	return {
		async recognize(image, signal): Promise<ImageTextRecognition> {
			signal.throwIfAborted();
			let workDir: string | undefined;
			try {
				const desktop = await options.desktop.locate();
				workDir = await mkdtemp(nodePath.join(options.tempDir ?? tmpdir(), "vetta-ocr-"));
				const inputPath = nodePath.join(
					workDir,
					`image${EXTENSION_BY_MIME[image.mimeType.toLowerCase()] ?? ".png"}`,
				);
				const outputPath = nodePath.join(workDir, "result.json");
				await writeFile(inputPath, Buffer.from(image.data, "base64"));
				const result = await run(async () => {
					signal.throwIfAborted();
					return options.desktop.run(desktop.path, ["--ocr-img", inputPath, "--output", outputPath], {
						signal,
						timeoutMs: options.timeoutMs ?? OCR_TIMEOUT_MS,
						maxBufferBytes: 32 * 1024 * 1024,
					});
				});
				signal.throwIfAborted();
				const response = parseOcrDesktopResponse(result.stdout);
				if (!response.ok) {
					return {
						kind: "unavailable",
						reason: response.error?.message ?? (result.stderr.trim() || "OCR failed"),
					};
				}
				const document = parseOcrJsonDocument(await readFile(response.output ?? outputPath, "utf8"));
				return {
					kind: "text",
					text: document.pages
						.map((page) => page.text)
						.join("\n")
						.trim(),
				};
			} catch (error) {
				if (signal.aborted || error instanceof DesktopCommandAbortedError) signal.throwIfAborted();
				return { kind: "unavailable", reason: error instanceof Error ? error.message : String(error) };
			} finally {
				if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
			}
		},
	};
}

let sharedRecognizer: ImageTextRecognizer | undefined;

/** 进程级默认识别器：复用共享桌面端口；并发闸门由 Coding Agent 在接入处包裹。 */
export function getNodeImageTextRecognizer(): ImageTextRecognizer {
	sharedRecognizer ??= createDesktopImageTextRecognizer({ desktop: getNodeVettaDesktopCommandPort() });
	return sharedRecognizer;
}
