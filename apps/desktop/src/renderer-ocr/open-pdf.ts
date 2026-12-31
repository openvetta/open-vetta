import { getDocument, type PDFDocumentProxy } from "pdfjs-dist";

/**
 * Chinese, Japanese and Korean PDFs often name a predefined character map
 * (GBK-EUC-H, UniGB-UCS2-H, 90ms-RKSJ-H, ...) instead of embedding one. pdf.js
 * ships these maps as separate files. Without `cMapUrl` it drops the text from
 * the text layer and from the rendered page, and only logs a warning.
 */
export function openPdf(data: Uint8Array, cMapUrl: string): Promise<PDFDocumentProxy> {
	return getDocument({ data, isEvalSupported: false, cMapUrl, cMapPacked: true }).promise;
}
