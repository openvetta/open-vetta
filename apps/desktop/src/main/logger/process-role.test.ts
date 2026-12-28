import { describe, expect, it } from "vitest";
import { resolveProcessRole } from "./process-role.js";

describe("resolveProcessRole", () => {
	it("maps shareable CLI argv to the matching log role with the same precedence as startup", () => {
		expect(resolveProcessRole(["vetta"])).toBe("gui");
		expect(resolveProcessRole(["vetta", "--ocr-pdf", "a.pdf"])).toBe("ocr-cli");
		expect(resolveProcessRole(["vetta", "action", "search"])).toBe("action-cli");
		expect(resolveProcessRole(["vetta", "pdf", "html-to-pdf"])).toBe("pdf-cli");
		expect(resolveProcessRole(["vetta", "--help"])).toBe("help-cli");
		expect(resolveProcessRole(["vetta", "--agent-rpc", "run"])).toBe("agent-rpc");
		expect(resolveProcessRole(["vetta", "action", "pdf", "ocr"])).toBe("ocr-cli");
	});
});
