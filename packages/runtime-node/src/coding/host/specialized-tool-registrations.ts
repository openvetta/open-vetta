import type { CodingToolRegistration } from "@vetta/runtime-tools";
import type { AsyncExecutionGate, CommandProcessPort, DesktopCommandPort } from "../shared/desktop-command.js";
import { createDocToPdfToolRegistration } from "../tools/doc-to-pdf/index.js";
import { createExtractTextFromImageToolRegistration } from "../tools/extract-text-from-image/index.js";
import { createExtractTextFromPdfToolRegistration } from "../tools/extract-text-from-pdf/index.js";
import {
	createRenderPdfPageToolRegistration,
	RenderPdfPageProcessAbortedError,
} from "../tools/render-pdf-page/index.js";
import { createNodeCommandProcessHost, NodeCommandProcessAbortedError } from "./command-process.js";
import { createNodeDocToPdfOperations } from "./doc-to-pdf-operations.js";
import { createNodeVettaDesktopCommandPort, getNodeVettaDesktopCommandPort } from "./vetta-desktop-command-port.js";

export interface NodeSpecializedToolRegistrationOptions {
	readonly executionGate: AsyncExecutionGate;
	readonly commandProcess?: CommandProcessPort;
	/** 由工具环境一次构造并共享；缺省时用共享端口，传入 commandProcess 时现建（仅测试使用）。 */
	readonly desktop?: DesktopCommandPort;
}

/** Creates the Node-backed document and OCR registrations for one session cwd. */
export function createNodeSpecializedToolRegistrations(
	cwd: string,
	options: NodeSpecializedToolRegistrationOptions,
): readonly CodingToolRegistration[] {
	const commandProcess = options.commandProcess ?? createNodeCommandProcessHost();
	const desktop =
		options.desktop ??
		(options.commandProcess
			? createNodeVettaDesktopCommandPort({ commandProcess })
			: getNodeVettaDesktopCommandPort());

	return [
		createDocToPdfToolRegistration(cwd, {
			operations: createNodeDocToPdfOperations({ commandProcess }),
		}),
		createExtractTextFromPdfToolRegistration(cwd, {
			desktop,
			process: desktop,
			executionGate: options.executionGate,
		}),
		createExtractTextFromImageToolRegistration(cwd, {
			desktop,
			executionGate: options.executionGate,
		}),
		createRenderPdfPageToolRegistration(cwd, {
			process: {
				async run(args, signal) {
					try {
						return await commandProcess.run("pdftoppm", args, {
							signal,
							timeoutMs: 5 * 60 * 1_000,
							maxBufferBytes: 4 * 1_024 * 1_024,
						});
					} catch (error) {
						if (error instanceof NodeCommandProcessAbortedError) {
							throw new RenderPdfPageProcessAbortedError();
						}
						throw error;
					}
				},
			},
		}),
	];
}
