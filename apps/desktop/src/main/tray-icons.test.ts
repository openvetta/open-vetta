import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const buildDir = join(__dirname, "..", "..", "build");
const trayDir = join(buildDir, "tray", "win");

/** 读 ICO 目录里的帧尺寸。 */
function icoFrameSizes(path: string): number[] {
	const bytes = readFileSync(path);
	const count = bytes.readUInt16LE(4);
	const sizes: number[] = [];
	for (let index = 0; index < count; index += 1) {
		const entry = 6 + index * 16;
		// 256 在目录项里写 0。
		sizes.push(bytes.readUInt8(entry) === 0 ? 256 : bytes.readUInt8(entry));
	}
	return sizes;
}

/** 帧是不是 PNG（以 PNG 签名开头）。 */
function icoFramesArePng(path: string): boolean {
	const bytes = readFileSync(path);
	const count = bytes.readUInt16LE(4);
	for (let index = 0; index < count; index += 1) {
		const offset = bytes.readUInt32LE(6 + index * 16 + 12);
		if (bytes.readUInt32BE(offset) !== 0x89504e47) return false;
	}
	return true;
}

/**
 * Windows 托盘图标必须与任务栏图标同源。
 *
 * 历史上托盘是一枚和产品图标无关的线框图形，换出厂图标时没跟着换，于是任务栏与托盘看起来
 * 像两个软件。现在两套都由 `build/app-icons/default.png` 派生（见
 * `scripts/build-tray-icons.mjs`），这里锁住「资源存在、尺寸齐全、格式正确」，
 * 防止手工改图标时又把托盘落下。
 */
describe("Windows 托盘图标", () => {
	it("明暗两套都在，且覆盖托盘需要的各档尺寸", () => {
		for (const name of ["tray-dark-taskbar.ico", "tray-light-taskbar.ico"]) {
			const sizes = icoFrameSizes(join(trayDir, name));
			// 缺档会让系统临时缩放，16px 下字形糊成一团。
			expect(sizes, name).toEqual(expect.arrayContaining([16, 20, 24, 32, 40, 48]));
		}
	});

	it("帧用 PNG 编码，与任务栏图标一致", () => {
		for (const name of ["tray-dark-taskbar.ico", "tray-light-taskbar.ico"]) {
			expect(icoFramesArePng(join(trayDir, name)), name).toBe(true);
		}
	});

	it("托盘与任务栏的母版同源：出厂图标 PNG 存在", () => {
		// 托盘图标由它派生；缺了母版就只能靠手工重做一遍托盘资源。
		expect(() => readFileSync(join(buildDir, "app-icons", "default.png"))).not.toThrow();
	});
});
