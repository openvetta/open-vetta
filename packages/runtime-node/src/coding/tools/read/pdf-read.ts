import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuntimeToolExecutionError, type RuntimeToolResult } from "@vetta/runtime-core/kernel";
import { DesktopCommandAbortedError, type DesktopCommandPort } from "../../shared/desktop-command.js";
import { parseOcrDesktopResponse, parseOcrJsonDocument } from "../../shared/ocr-document.js";
import { DEFAULT_MAX_BYTES, formatSize } from "../../shared/truncation.js";

export const PDF_DEFAULT_PAGE_COUNT = 10;
export const PDF_MAX_PAGES_PER_CALL = 20;
const PDF_RENDER_DPI = 150;
const PDF_READ_TIMEOUT_MS = 10 * 60 * 1000;
const PDF_MAGIC = "%PDF-";

export const PDF_DESKTOP_MISSING_MESSAGE = "Reading PDF files requires Vetta Desktop, which was not found.";

export interface PdfPageSelection {
	readonly first: number;
	readonly last: number;
	/** True when the caller did not pass `pages` and the default window applies. */
	readonly isDefault: boolean;
}

export type PdfPageContent =
	| { readonly kind: "text"; readonly page: number; readonly text: string }
	| { readonly kind: "scanned"; readonly page: number; readonly imagePath: string };

export interface PdfPagesRead {
	readonly totalPages: number;
	readonly pages: readonly PdfPageContent[];
}

export function hasPdfMagic(buffer: Buffer): boolean {
	return buffer.subarray(0, PDF_MAGIC.length).toString("latin1") === PDF_MAGIC;
}

function pdfError(message: string, code: string, metadata?: Record<string, unknown>): RuntimeToolExecutionError {
	return new RuntimeToolExecutionError(message, { code, retryable: false, metadata });
}

export function rejectOffsetLimitForPdf(offset: number | undefined, limit: number | undefined): void {
	if (offset === undefined && limit === undefined) return;
	throw pdfError(
		'offset and limit do not apply to PDF files. Use `pages` instead, for example pages="3" or pages="1-5".',
		"read_pdf_offset_limit_unsupported",
	);
}

export function parsePdfPages(pages: string | undefined): PdfPageSelection {
	if (pages === undefined) return { first: 1, last: PDF_DEFAULT_PAGE_COUNT, isDefault: true };
	const match = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(pages);
	if (!match) {
		throw pdfError(
			`Invalid pages "${pages}". Use a single page like "3" or a range like "1-5".`,
			"read_pdf_pages_invalid",
		);
	}
	const first = Number(match[1]);
	const last = match[2] === undefined ? first : Number(match[2]);
	if (first < 1 || last < first) {
		throw pdfError(
			`Invalid pages "${pages}". Pages are 1-based and the range must not run backwards.`,
			"read_pdf_pages_invalid",
		);
	}
	const count = last - first + 1;
	if (count > PDF_MAX_PAGES_PER_CALL) {
		throw pdfError(
			`pages "${pages}" covers ${count} pages; at most ${PDF_MAX_PAGES_PER_CALL} pages can be read per call. Split it into smaller ranges.`,
			"read_pdf_too_many_pages",
		);
	}
	return { first, last, isDefault: false };
}

/**
 * Reads the requested pages through Vetta Desktop: pages with a text layer come back as text,
 * the rest are rendered to PNG files inside `workDir`. No OCR happens here; scanned pages reach
 * the model as images and are projected to text later when the model cannot view images.
 */
async function extractPdfPages(
	desktop: DesktopCommandPort,
	pdfBytes: Buffer,
	selection: PdfPageSelection,
	workDir: string,
	signal: AbortSignal,
): Promise<PdfPagesRead> {
	let executable: string;
	try {
		executable = (await desktop.locate()).path;
	} catch {
		throw pdfError(PDF_DESKTOP_MISSING_MESSAGE, "read_pdf_desktop_missing");
	}
	const inputPath = join(workDir, "input.pdf");
	const outputPath = join(workDir, "result.json");
	const imageDir = join(workDir, "pages");
	await writeFile(inputPath, pdfBytes);
	signal.throwIfAborted();
	let stdout: string;
	let stderr: string;
	try {
		({ stdout, stderr } = await desktop.run(
			executable,
			[
				"--ocr-pdf",
				inputPath,
				"--output",
				outputPath,
				"--pages",
				`${selection.first}-${selection.last}`,
				"--dpi",
				String(PDF_RENDER_DPI),
				"--render-scanned",
				imageDir,
			],
			{ signal, timeoutMs: PDF_READ_TIMEOUT_MS, maxBufferBytes: 8 * 1024 * 1024 },
		));
	} catch (error) {
		if (error instanceof DesktopCommandAbortedError) throw new Error("Operation aborted");
		throw error;
	}
	signal.throwIfAborted();
	const response = parseOcrDesktopResponse(stdout);
	if (!response.ok) {
		throw pdfError(
			`Failed to read PDF: ${response.error?.message ?? (stderr.trim() || "unknown error")}`,
			"read_pdf_failed",
		);
	}
	const document = parseOcrJsonDocument(await readFile(response.output ?? outputPath, "utf8"));
	const totalPages = document.meta.totalPages;
	if (typeof totalPages !== "number") {
		throw pdfError("Failed to read PDF: Vetta Desktop did not report the page count.", "read_pdf_failed");
	}
	const pages: PdfPageContent[] = [];
	for (const page of [...document.pages].sort((a, b) => a.page - b.page)) {
		if (page.source === "image") {
			if (!page.image)
				throw pdfError(`Failed to read PDF: page ${page.page} has no rendered image.`, "read_pdf_failed");
			pages.push({ kind: "scanned", page: page.page, imagePath: page.image });
		} else {
			pages.push({ kind: "text", page: page.page, text: page.text });
		}
	}
	return { totalPages, pages };
}

function sliceToBytes(text: string, maxBytes: number): string {
	let slice = text.slice(0, maxBytes);
	while (Buffer.byteLength(slice, "utf8") > maxBytes) slice = slice.slice(0, Math.floor(slice.length * 0.9));
	return slice;
}

export interface ReadPdfOptions {
	readonly desktop: DesktopCommandPort | undefined;
	readonly tempDirectory?: string;
	/** Converts one rendered page image through the read tool's resize/convert pipeline. */
	readonly readPageImage: (imagePath: string) => Promise<RuntimeToolResult["content"]>;
}

export async function readPdf(
	pdfBytes: Buffer,
	pages: string | undefined,
	signal: AbortSignal,
	options: ReadPdfOptions,
): Promise<RuntimeToolResult> {
	const selection = parsePdfPages(pages);
	if (!options.desktop) throw pdfError(PDF_DESKTOP_MISSING_MESSAGE, "read_pdf_desktop_missing");
	signal.throwIfAborted();
	const workDir = await mkdtemp(join(options.tempDirectory ?? tmpdir(), "vetta-read-pdf-"));
	try {
		const read = await extractPdfPages(options.desktop, pdfBytes, selection, workDir, signal);
		const { totalPages } = read;
		if (selection.first > totalPages) {
			throw pdfError(
				`Page ${selection.first} is out of range: the PDF has ${totalPages} page${totalPages === 1 ? "" : "s"}.`,
				"read_pdf_pages_out_of_range",
				{ totalPages },
			);
		}
		if (!selection.isDefault && selection.last > totalPages) {
			throw pdfError(
				`Pages ${selection.first}-${selection.last} are out of range: the PDF has ${totalPages} page${totalPages === 1 ? "" : "s"}.`,
				"read_pdf_pages_out_of_range",
				{ totalPages },
			);
		}

		const content: RuntimeToolResult["content"][number][] = [];
		let remainingBytes = DEFAULT_MAX_BYTES;
		let lastShown = selection.first - 1;
		let truncatedAt: number | undefined;
		for (const page of read.pages) {
			signal.throwIfAborted();
			if (page.kind === "scanned") {
				const image = await options.readPageImage(page.imagePath);
				content.push({ type: "text", text: `--- Page ${page.page} (scanned, image follows) ---` }, ...image);
				lastShown = page.page;
				continue;
			}
			const block = `--- Page ${page.page} ---\n${page.text}`;
			const size = Buffer.byteLength(block, "utf8");
			if (remainingBytes <= 0) {
				truncatedAt = page.page;
				break;
			}
			if (size > remainingBytes) {
				content.push({
					type: "text",
					text: `${sliceToBytes(block, remainingBytes)}\n[Page ${page.page} truncated at ${formatSize(DEFAULT_MAX_BYTES)} of text.]`,
				});
				lastShown = page.page;
				truncatedAt = page.page + 1;
				break;
			}
			remainingBytes -= size;
			content.push({ type: "text", text: block });
			lastShown = page.page;
		}

		const footer = formatFooter(selection, lastShown, totalPages, truncatedAt);
		if (footer) content.push({ type: "text", text: footer });
		if (content.length === 0)
			content.push({ type: "text", text: `[PDF has ${totalPages} pages; none were returned.]` });
		return { content, details: undefined };
	} finally {
		await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
	}
}

function formatFooter(
	selection: PdfPageSelection,
	lastShown: number,
	totalPages: number,
	truncatedAt: number | undefined,
): string | undefined {
	const shown = `${selection.first}-${lastShown}`;
	const next = lastShown + 1;
	const nextRange = `${next}-${Math.min(totalPages, next + PDF_DEFAULT_PAGE_COUNT - 1)}`;
	if (truncatedAt !== undefined && truncatedAt <= totalPages) {
		return `[Showing pages ${shown} of ${totalPages} (${formatSize(DEFAULT_MAX_BYTES)} text limit). Use pages="${truncatedAt}" or a range starting there to continue.]`;
	}
	if (lastShown < totalPages) {
		return `[Showing pages ${shown} of ${totalPages}. Use pages="${nextRange}" to read more (up to ${PDF_MAX_PAGES_PER_CALL} pages per call).]`;
	}
	return undefined;
}
