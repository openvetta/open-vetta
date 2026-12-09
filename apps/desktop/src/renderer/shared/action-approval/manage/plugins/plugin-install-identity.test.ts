import { describe, expect, it } from "vitest";
import { identifyPluginPath, identifyPluginUrl, shortDigest, splitAddressTail } from "./plugin-install-identity";

describe("安装舞台上的插件名", () => {
	it("URL 取最后一段文件名，去掉包后缀并拆出版本，副标题是主机", () => {
		expect(identifyPluginUrl("https://cdn.example.com/plugins/my%20plugin-0.1.0.vettapkg")).toEqual({
			name: "my plugin",
			version: "0.1.0",
			detail: "cdn.example.com",
		});
	});

	it("URL 没有路径时用主机名做名字；不是合法 URL 时原样显示", () => {
		expect(identifyPluginUrl("https://example.com/")).toEqual({ name: "example.com", detail: "example.com" });
		expect(identifyPluginUrl("  not a url ")).toEqual({ name: "not a url" });
	});

	it("本地路径取文件名；Windows 路径、结尾斜杠、预发布版本、没有版本都认", () => {
		expect(identifyPluginPath("/Users/me/dist/approval-demo-0.1.0.vettapkg")).toEqual({
			name: "approval-demo",
			version: "0.1.0",
		});
		expect(identifyPluginPath("C:\\plugins\\demo_v2.0.0-beta.1.zip")).toEqual({
			name: "demo",
			version: "2.0.0-beta.1",
		});
		expect(identifyPluginPath("/work/my-plugin/")).toEqual({ name: "my-plugin" });
	});

	it("地址在最后一段前切开，文件名单独保留", () => {
		expect(splitAddressTail("/a/b/c.vettapkg")).toEqual(["/a/b", "/c.vettapkg"]);
		expect(splitAddressTail("C:\\x\\y.zip")).toEqual(["C:\\x", "\\y.zip"]);
		expect(splitAddressTail("plain")).toEqual(["", "plain"]);
	});

	it("摘要保留首尾，短串原样", () => {
		expect(shortDigest("a".repeat(10) + "b".repeat(46) + "c".repeat(8))).toBe(`${"a".repeat(10)}…${"c".repeat(8)}`);
		expect(shortDigest("abc")).toBe("abc");
	});
});
