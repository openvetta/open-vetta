import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { openPdf } from "./open-pdf.js";

const cMapUrl = `${resolve(dirname(createRequire(import.meta.url).resolve("pdfjs-dist")), "../cmaps")}/`;

/** One page with a single line of text in a font that is not embedded and only names its character map. */
function createPdf(encoding: string, ordering: string, textHex: string): Uint8Array {
	const content = `BT /F1 14 Tf 60 780 Td <${textHex}> Tj ET`;
	const objects = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
		`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
		`<< /Type /Font /Subtype /Type0 /BaseFont /Sample /Encoding /${encoding} /DescendantFonts [6 0 R] >>`,
		`<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Sample /CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement 2 >> /FontDescriptor 7 0 R >>`,
		"<< /Type /FontDescriptor /FontName /Sample /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>",
	];
	let pdf = "%PDF-1.4\n";
	const offsets = objects.map((object, index) => {
		const offset = pdf.length;
		pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
		return `${String(offset).padStart(10, "0")} 00000 n \n`;
	});
	const xrefOffset = pdf.length;
	pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}`;
	pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
	return new TextEncoder().encode(pdf);
}

describe("openPdf", () => {
	it.each([
		["GBK-EUC-H", "GB1", "b5e7d7d3b7a2c6b1", "电子发票"],
		["UniGB-UCS2-H", "GB1", "75355b5053d17968", "电子发票"],
		["90ms-RKSJ-H", "Japan1", "90bf8b818f91", "請求書"],
		["KSCms-UHC-H", "Korea1", "c7d1b1b9beee", "한국어"],
	])("reads text that uses the predefined character map %s", async (encoding, ordering, textHex, expected) => {
		const pdf = await openPdf(createPdf(encoding, ordering, textHex), cMapUrl);
		try {
			const { items } = await (await pdf.getPage(1)).getTextContent();
			expect(items.map((item) => ("str" in item ? item.str : "")).join("")).toBe(expected);
		} finally {
			await pdf.destroy();
		}
	});
});
