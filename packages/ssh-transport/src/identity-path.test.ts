import { describe, expect, it } from "vitest";
import { expandIdentityPath, resolveIdentityPath, stripMatchingQuotes } from "./identity-path.js";

describe("expandIdentityPath", () => {
	it("在 POSIX 上展开 ~/ 与裸 ~", () => {
		expect(expandIdentityPath("~/.ssh/id_ed25519", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/.ssh/id_ed25519",
		);
		expect(expandIdentityPath("~", { platform: "darwin", homeDir: "/Users/me" })).toBe("/Users/me");
	});

	it("在 Windows 上兼容正反斜杠", () => {
		expect(expandIdentityPath("~/.ssh/id_ed25519", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me\\.ssh\\id_ed25519",
		);
		expect(expandIdentityPath("~\\.ssh\\id_rsa", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me\\.ssh\\id_rsa",
		);
	});

	it("展开 %USERPROFILE%（大小写不敏感，兼容 / 与 \\）", () => {
		expect(
			expandIdentityPath("%USERPROFILE%\\.ssh\\id_ed25519", { platform: "win32", homeDir: "C:\\Users\\me" }),
		).toBe("C:\\Users\\me\\.ssh\\id_ed25519");
		expect(expandIdentityPath("%userprofile%", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me",
		);
	});

	it("剥掉整串成对的引号，但保留路径内部的特殊字符", () => {
		expect(
			expandIdentityPath('"C:\\Users\\me\\.ssh\\my key.pem"', { platform: "win32", homeDir: "C:\\Users\\me" }),
		).toBe("C:\\Users\\me\\.ssh\\my key.pem");
		expect(expandIdentityPath("'/home/me/keys/it's $HOME; 密钥'", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/keys/it's $HOME; 密钥",
		);
	});

	it("未匹配家目录写法的路径原样保留", () => {
		expect(expandIdentityPath("/var/keys/id_ed25519", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/var/keys/id_ed25519",
		);
		expect(expandIdentityPath("  ~/.ssh/id_rsa  ", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/.ssh/id_rsa",
		);
	});

	it("展开家目录时保留 .. 段，不提前折叠符号链接路径", () => {
		expect(expandIdentityPath("~/.ssh/link/../key", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/.ssh/link/../key",
		);
		expect(
			expandIdentityPath("%USERPROFILE%\\.ssh\\link\\..\\key", { platform: "win32", homeDir: "C:\\Users\\me" }),
		).toBe("C:\\Users\\me\\.ssh\\link\\..\\key");
	});
});

describe("resolveIdentityPath", () => {
	it("展开后解析为当前平台的绝对路径，且绝对路径不折叠 ..", () => {
		expect(resolveIdentityPath("~/.ssh/id_ed25519", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/.ssh/id_ed25519",
		);
		expect(resolveIdentityPath("~/.ssh/link/../key", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/.ssh/link/../key",
		);
		expect(resolveIdentityPath("/A/.ssh/link/../key", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/A/.ssh/link/../key",
		);
		expect(resolveIdentityPath("   ", { platform: "linux", homeDir: "/home/me" })).toBe("");
	});
});

describe("stripMatchingQuotes", () => {
	it("只剥一层，嵌套引号按一层处理——检查与连接共用这一份规则", () => {
		expect(stripMatchingQuotes(`"'x'"`)).toBe("'x'");
		expect(stripMatchingQuotes('"x"')).toBe("x");
		expect(stripMatchingQuotes("x")).toBe("x");
	});
});
