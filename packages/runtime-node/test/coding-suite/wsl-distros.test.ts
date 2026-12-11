import { describe, expect, it } from "vitest";
import { isInternalWslDistro, listWslDistros, parseWslDistroList } from "../../src/coding/index.js";

describe("WSL 发行版解析", () => {
	it("逐行取出名字，忽略空行与 wsl 自己的警告", () => {
		const output = "Ubuntu\r\nkali-linux\r\n\r\nwsl: 检测到 localhost 代理配置\r\n";

		expect(parseWslDistroList(output)).toEqual(["Ubuntu", "kali-linux"]);
	});

	it("漏设 WSL_UTF8 时的 UTF-16LE 乱码也能还原", () => {
		// 真实输出被按 utf8 解出来时，每个字符后面跟一个 NUL。
		const mangled = "U\0b\0u\0n\0t\0u\0\r\0\n\0";

		expect(parseWslDistroList(mangled)).toEqual(["Ubuntu"]);
	});

	it.each(["docker-desktop", "Docker-Desktop", "podman-machine-default", "rancher-desktop"])(
		"%s 被认作内部发行版",
		(name) => {
			expect(isInternalWslDistro(name)).toBe(true);
		},
	);

	it.each(["Ubuntu", "kali-linux", "Debian", "Ubuntu-22.04"])("%s 是用户发行版", (name) => {
		expect(isInternalWslDistro(name)).toBe(false);
	});
});

describe("listWslDistros", () => {
	it("非 Windows 返回空列表而不是报错：没有 WSL 是正常事实", () => {
		expect(listWslDistros({ platform: "darwin" })).toEqual([]);
	});

	it("标记内部发行版，让界面可以默认藏起来", () => {
		const distros = listWslDistros({
			platform: "win32",
			run: () => ({ status: 0, stdout: "Ubuntu\ndocker-desktop\nkali-linux\npodman-machine-default\n" }),
		});

		expect(distros).toEqual([
			{ name: "Ubuntu", internal: false },
			{ name: "docker-desktop", internal: true },
			{ name: "kali-linux", internal: false },
			{ name: "podman-machine-default", internal: true },
		]);
	});

	it("一个发行版都没装时返回空列表", () => {
		expect(listWslDistros({ platform: "win32", run: () => ({ status: 1, stdout: "" }) })).toEqual([]);
	});

	it("wsl.exe 不存在时也不抛", () => {
		expect(listWslDistros({ platform: "win32", run: () => ({ status: null, stdout: "" }) })).toEqual([]);
	});
});
