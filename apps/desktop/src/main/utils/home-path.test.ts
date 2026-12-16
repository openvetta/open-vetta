import { describe, expect, it } from "vitest";
import { resolveHomePath } from "./home-path.js";

describe("resolveHomePath", () => {
	it("展开 ~ 与 %USERPROFILE% 后解析为当前平台的绝对路径", () => {
		expect(resolveHomePath("~/.ssh/id_ed25519", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/.ssh/id_ed25519",
		);
		expect(resolveHomePath("%USERPROFILE%\\.ssh\\id_ed25519", { platform: "win32", homeDir: "C:\\Users\\me" })).toBe(
			"C:\\Users\\me\\.ssh\\id_ed25519",
		);
	});

	it("剥掉成对引号，空串返回空串", () => {
		expect(resolveHomePath("'/home/me/keys/my key.pem'", { platform: "linux", homeDir: "/home/me" })).toBe(
			"/home/me/keys/my key.pem",
		);
		expect(resolveHomePath("   ", { platform: "linux", homeDir: "/home/me" })).toBe("");
	});
});
