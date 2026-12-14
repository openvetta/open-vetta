/**
 * 生成 Windows 托盘图标，让托盘与任务栏、页头品牌位显示同一个 logo。
 *
 * 托盘图标历史上是一枚和产品图标无关的线框图形，换出厂图标时没跟着换，于是任务栏
 * （`build/icon.ico`）与托盘（`build/tray/win/*.ico`）看起来像两个软件。这里不再手工
 * 维护一份独立美术资源，而是从出厂图标的母版（`build/app-icons/default.png`）派生：
 * 托盘只有 16px 的显示空间，满铺的黑底方块贴到任务栏上就是一块糊，所以按 Windows
 * 托盘惯例去掉底色、只留单色字形，并按任务栏明暗出两套。
 *
 * 输入是仓库里已有的事实源，输出进版本库（`bun run icons:tray` 重新生成）：
 * - `tray/win/tray-dark-taskbar.ico`：白色字形，给深色任务栏。
 * - `tray/win/tray-light-taskbar.ico`：黑色字形，给浅色任务栏。
 *
 * 只依赖 sharp（读母版、逐档缩放）。ico 容器自己拼：几百字节的目录头，不值得为它引一个
 * 编码器，也不该让托盘资源依赖打包工具的内部实现。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const projectRoot = join(import.meta.dirname, "..");
const buildDir = join(projectRoot, "build");
const sourcePath = join(buildDir, "app-icons", "default.png");
const trayWinDir = join(buildDir, "tray", "win");

/**
 * 字形相对 256 画布占的比例。
 *
 * 母版是满铺方块（边到边），而托盘图标本身没有外边距，满幅字形在 16px 下会顶到格子
 * 边缘、和旁边的系统图标贴在一起。留一圈空隙才能和系统图标同一视觉尺寸。
 */
const GLYPH_INSET = 0.08;

/** Windows 托盘按缩放比例挑这几档，每档都要自带，否则系统会临时缩、边缘糊。 */
const FRAME_SIZES = [16, 20, 24, 32, 40, 48];

/** 亮度阈值：母版是「近黑底 + 白色像素块 + 蓝色点缀」，蓝点缀（约 0.28）留在阈值下。 */
const GLYPH_LUMA_THRESHOLD = 0.6;

/**
 * 把满铺的出厂图标转成单色字形。
 *
 * 只保留亮度、丢弃色相：蓝色点缀在 16px 上只剩一两个像素，既看不出来又会把字形糊成灰，
 * 托盘图标的可读性来自轮廓。母版自带的圆角透明边不参与——字形是内容，不是图标底板。
 */
async function renderGlyph(color) {
	const { data, info } = await sharp(sourcePath)
		// 先放大再二值化：母版 512，直接缩到 16px 会把像素块的边缘糊成抗锯齿灰阶。
		.resize(1024, 1024, { kernel: "nearest" })
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	const out = Buffer.alloc(info.width * info.height * 4);
	for (let index = 0; index < info.width * info.height; index += 1) {
		const offset = index * 4;
		if (data[offset + 3] < 128) continue;
		const luma = (0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2]) / 255;
		if (luma < GLYPH_LUMA_THRESHOLD) continue;
		out[offset] = color[0];
		out[offset + 1] = color[1];
		out[offset + 2] = color[2];
		out[offset + 3] = 255;
	}
	return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } });
}

/** 裁到字形实际边界，再按固定内边距居中：两套图标的字形大小与位置必须完全一致。 */
async function normalizeGlyph(glyph) {
	const trimmed = await glyph.trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true });
	const side = Math.max(trimmed.info.width, trimmed.info.height);
	const canvasSide = Math.round(side / (1 - GLYPH_INSET * 2));
	return sharp({
		create: { width: canvasSide, height: canvasSide, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
	})
		.composite([{ input: trimmed.data, gravity: "center" }])
		.png()
		.toBuffer();
}

/**
 * 写一个多尺寸 .ico。
 *
 * 各档从母版按最近邻直接缩，不经过中间尺寸：像素块字形需要硬边，二次插值会让 16px 的
 * 横条灰成两行。
 */
async function buildIco(glyph, outputPath, label) {
	const frames = [];
	for (const size of FRAME_SIZES) {
		const png = await sharp(glyph).resize(size, size, { kernel: "nearest" }).png().toBuffer();
		const { width } = await sharp(png).metadata();
		if (width !== size) throw new Error(`[build-tray-icons] frame ${label}/${size} rendered at ${width}px`);
		frames.push({ size, png });
	}
	writeFileSync(outputPath, encodeIco(frames));
}

/**
 * ICO 容器：6 字节目录头 + 每帧 16 字节目录项 + 各帧 PNG 数据。
 * 帧用 PNG 而不是 BMP，与 `build/icon.ico` 里既有帧的存法一致，也省去手工写 DIB 头。
 */
function encodeIco(frames) {
	const header = Buffer.alloc(6);
	header.writeUInt16LE(0, 0);
	header.writeUInt16LE(1, 2); // 1 = icon
	header.writeUInt16LE(frames.length, 4);
	const directory = Buffer.alloc(16 * frames.length);
	let offset = header.length + directory.length;
	frames.forEach(({ size, png }, index) => {
		const entry = index * 16;
		// 256 在目录项里写 0：这一格只有一个字节。
		directory.writeUInt8(size >= 256 ? 0 : size, entry);
		directory.writeUInt8(size >= 256 ? 0 : size, entry + 1);
		directory.writeUInt8(0, entry + 2); // 调色板颜色数，PNG 帧恒为 0
		directory.writeUInt8(0, entry + 3); // 保留
		directory.writeUInt16LE(1, entry + 4); // 色彩平面
		directory.writeUInt16LE(32, entry + 6); // 位深
		directory.writeUInt32LE(png.length, entry + 8);
		directory.writeUInt32LE(offset, entry + 12);
		offset += png.length;
	});
	return Buffer.concat([header, directory, ...frames.map(({ png }) => png)]);
}

async function main() {
	mkdirSync(trayWinDir, { recursive: true });
	const dark = await normalizeGlyph(await renderGlyph([255, 255, 255]));
	const light = await normalizeGlyph(await renderGlyph([0, 0, 0]));
	await buildIco(dark, join(trayWinDir, "tray-dark-taskbar.ico"), "dark");
	await buildIco(light, join(trayWinDir, "tray-light-taskbar.ico"), "light");
	console.log(`[build-tray-icons] wrote tray-dark-taskbar.ico and tray-light-taskbar.ico in ${trayWinDir}`);
}

await main();
