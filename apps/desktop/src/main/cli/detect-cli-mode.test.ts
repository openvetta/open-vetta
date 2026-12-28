import { describe, expect, it } from "vitest";
import { detectCliMode } from "./detect-cli-mode.js";

describe("detectCliMode", () => {
	it("detects one-shot CLI modes and the agent-rpc discriminator from argv", () => {
		expect(detectCliMode(["vetta"])).toBeNull();
		expect(detectCliMode(["vetta", "--ocr-pdf", "a.pdf"])).toBe("ocr");
		expect(detectCliMode(["vetta", "ocr", "img", "a.png"])).toBe("ocr");
		expect(detectCliMode(["vetta", "action", "search"])).toBe("action");
		expect(detectCliMode(["vetta", "pdf", "html-to-pdf"])).toBe("pdf");
		expect(detectCliMode(["vetta", "--html-to-pdf", "a.html"])).toBe("pdf");
		expect(detectCliMode(["vetta", "--help"])).toBe("help");
		expect(detectCliMode(["vetta", "--agent-rpc", "run"])).toBe("agent-rpc");
	});

	it("preserves parser precedence independent of argv order", () => {
		expect(detectCliMode(["vetta", "action", "--ocr-pdf", "x.pdf"])).toBe("ocr");
		expect(detectCliMode(["vetta", "--help", "action"])).toBe("action");
		expect(detectCliMode(["vetta", "--help", "pdf"])).toBe("pdf");
		expect(detectCliMode(["vetta", "--agent-rpc", "--help"])).toBe("help");
	});
});
