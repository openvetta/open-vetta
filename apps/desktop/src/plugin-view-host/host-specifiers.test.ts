import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HOST_SPECIFIERS } from "./host-specifiers";

// 桌面主进程用 `vetta-host://<name>` 协议向插件提供宿主模块；手机页面用 import map 顶替同一批说明符。
// 两边的名单要保持一致，否则某个插件在桌面能加载、在手机上一导入就报错。
const protocolSource = readFileSync(new URL("../main/plugins/plugin-protocol.ts", import.meta.url), "utf8");
const servedByDesktop = [...protocolSource.matchAll(/moduleName === "([^"]+)"/gu)].map(
	(match) => `vetta-host://${match[1]}`,
);
const servedByPage = Object.values(HOST_SPECIFIERS).flat();

describe("vetta-host:// specifiers", () => {
	it("are the same set the desktop protocol serves", () => {
		expect(servedByDesktop.length).toBeGreaterThan(0);
		expect([...servedByPage].sort()).toEqual([...servedByDesktop].sort());
	});

	it("each have a shim entry to build", () => {
		for (const name of Object.keys(HOST_SPECIFIERS)) {
			expect(existsSync(new URL(`./shims/${name}.ts`, import.meta.url)), name).toBe(true);
		}
	});
});
