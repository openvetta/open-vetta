import { describe, expect, it } from "vitest";
import { identifyPluginPath, identifyPluginUrl, shortDigest } from "./plugin-install-identity";

describe("安装舞台上的插件名", () => {
	it("URL 取最后一段文件名并去掉包后缀，副标题是主机", () => {
		expect(identifyPluginUrl("https://cdn.example.com/plugins/my%20plugin-0.1.0.vettapkg")).toEqual({
			name: "my plugin-0.1.0",
			detail: "cdn.example.com",
		});
	});

	it("URL 没有路径时用主机名做名字；不是合法 URL 时原样显示", () => {
		expect(identifyPluginUrl("https://example.com/")).toEqual({ name: "example.com", detail: "example.com" });
		expect(identifyPluginUrl("  not a url ")).toEqual({ name: "not a url" });
	});

	it("本地路径取文件名，副标题是所在文件夹；Windows 路径和结尾斜杠也认", () => {
		expect(identifyPluginPath("/Users/me/dist/git-0.8.0.vettapkg")).toEqual({
			name: "git-0.8.0",
			detail: "/Users/me/dist",
		});
		expect(identifyPluginPath("C:\\plugins\\demo.zip")).toEqual({ name: "demo", detail: "C:\\plugins" });
		expect(identifyPluginPath("/work/my-plugin/")).toEqual({ name: "my-plugin", detail: "/work" });
	});

	it("摘要保留首尾，短串原样", () => {
		expect(shortDigest("a".repeat(10) + "b".repeat(46) + "c".repeat(8))).toBe(`${"a".repeat(10)}…${"c".repeat(8)}`);
		expect(shortDigest("abc")).toBe("abc");
	});
});
