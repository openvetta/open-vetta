import { describe, expect, it } from "vitest";
import { baseName, hasPptxExtension, isAbsolutePath, joinPath, pathSeparator, trimTrailingSeparators } from "../src/pptx/paths";

describe("joinPath", () => {
	it("拼 POSIX 路径且不产生双斜杠", () => {
		expect(joinPath("/home/me/deck", "a.pptx")).toBe("/home/me/deck/a.pptx");
		expect(joinPath("/home/me/deck/", "a.pptx")).toBe("/home/me/deck/a.pptx");
		expect(joinPath("/", "a.pptx")).toBe("/a.pptx");
	});

	it("拼 Windows 路径时沿用反斜杠", () => {
		expect(joinPath("C:\\work\\deck", "a.pptx")).toBe("C:\\work\\deck\\a.pptx");
		expect(joinPath("C:\\work\\deck\\", "a.pptx")).toBe("C:\\work\\deck\\a.pptx");
		expect(joinPath("C:\\", "a.pptx")).toBe("C:\\a.pptx");
	});

	it("UNC 共享路径保持前缀", () => {
		expect(joinPath("\\\\server\\share\\deck", "a.pptx")).toBe("\\\\server\\share\\deck\\a.pptx");
	});

	it("去掉名字自带的开头分隔符，避免拼成绝对路径", () => {
		expect(joinPath("/home/me", "/etc/passwd.pptx")).toBe("/home/me/etc/passwd.pptx");
	});
});

describe("baseName", () => {
	it("同时认两种分隔符", () => {
		expect(baseName("/home/me/a.pptx")).toBe("a.pptx");
		expect(baseName("C:\\work\\a.pptx")).toBe("a.pptx");
		expect(baseName("/home/me/")).toBe("me");
	});
});

describe("hasPptxExtension", () => {
	it("大小写不敏感：Windows 上 .PPTX 与 .pptx 是同一个文件", () => {
		expect(hasPptxExtension("deck.pptx")).toBe(true);
		expect(hasPptxExtension("deck.PPTX")).toBe(true);
		expect(hasPptxExtension(" deck.pptx ")).toBe(true);
	});

	it("拒绝非 pptx 与仅含扩展名的名字", () => {
		expect(hasPptxExtension("deck.pptx.bak")).toBe(false);
		expect(hasPptxExtension("deck.ppt")).toBe(false);
		expect(hasPptxExtension(".pptx")).toBe(false);
	});
});

describe("isAbsolutePath", () => {
	it("接受 POSIX、盘符、UNC 与远程项目 URI", () => {
		expect(isAbsolutePath("/home/me/a.pptx")).toBe(true);
		expect(isAbsolutePath("C:\\work\\a.pptx")).toBe(true);
		expect(isAbsolutePath("C:/work/a.pptx")).toBe(true);
		expect(isAbsolutePath("\\\\server\\share\\a.pptx")).toBe(true);
		expect(isAbsolutePath("ssh://host-1/srv/a.pptx")).toBe(true);
	});

	it("拒绝相对路径", () => {
		expect(isAbsolutePath("out/a.pptx")).toBe(false);
		expect(isAbsolutePath("./a.pptx")).toBe(false);
		expect(isAbsolutePath("C:a.pptx")).toBe(false);
	});
});

describe("分隔符工具", () => {
	it("按路径风格选分隔符", () => {
		expect(pathSeparator("C:\\work")).toBe("\\");
		expect(pathSeparator("/home/me")).toBe("/");
	});

	it("去尾分隔符但保留根", () => {
		expect(trimTrailingSeparators("/home/me/")).toBe("/home/me");
		expect(trimTrailingSeparators("C:\\work\\")).toBe("C:\\work");
		expect(trimTrailingSeparators("/")).toBe("");
	});
});
