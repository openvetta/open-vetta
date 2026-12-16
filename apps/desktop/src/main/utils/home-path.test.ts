import { describe, expect, it } from "vitest";
import { expandHomePath, resolveHomePath } from "./home-path.js";

describe("expandHomePath", () => {
	it("在 POSIX 上展开 ~/ 与裸 ~", () => {
		expect(expandHomePath("~/.ssh/id_ed25519", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/.ssh/id_ed25519",
		);
		expect(expandHomePath("~", { platform: "darwin", homeDir: "/Users/me" })).toBe("/Users/me");
	});

	it("在 Windows 上兼容正反斜杠", () => {
		expect(expandHomePath("~/.ssh/id_ed25519", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me\\.ssh\\id_ed25519",
		);
		expect(expandHomePath("~\\.ssh\\id_rsa", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me\\.ssh\\id_rsa",
		);
	});

	it("展开 %USERPROFILE%（大小写不敏感，兼容 / 与 \\）", () => {
		expect(expandHomePath("%USERPROFILE%\\.ssh\\id_ed25519", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me\\.ssh\\id_ed25519",
		);
		expect(expandHomePath("%userprofile%/.ssh/id_rsa", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me\\.ssh\\id_rsa",
		);
		expect(expandHomePath("%USERPROFILE%", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe("C:\\Users\\me");
	});

	it("剥掉整串成对的引号，但保留路径内部的特殊字符", () => {
		expect(expandHomePath('"C:\\Users\\me\\.ssh\\my key.pem"', { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me\\.ssh\\my key.pem",
		);
		expect(expandHomePath("'/home/me/keys/it's $HOME; 密钥'", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/keys/it's $HOME; 密钥",
		);
	});

	it("未匹配家目录写法的路径原样保留", () => {
		expect(expandHomePath("/var/keys/id_ed25519", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/var/keys/id_ed25519",
		);
		expect(expandHomePath("D:\\keys\\id_rsa", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"D:\\keys\\id_rsa",
		);
		expect(expandHomePath("  ~/.ssh/id_rsa  ", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/.ssh/id_rsa",
		);
	});
});

describe("resolveHomePath", () => {
	it("展开后解析为当前平台的绝对路径", () => {
		expect(resolveHomePath("~/.ssh/id_ed25519", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/.ssh/id_ed25519",
		);
		expect(resolveHomePath("%USERPROFILE%\\.ssh\\id_ed25519", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me\\.ssh\\id_ed25519",
		);
		expect(resolveHomePath("   ", { platform: "linux", homeDir: "/home/me" })).toBe("");
	});
});
