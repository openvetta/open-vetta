/**
 * 生成出厂应用图标的母版 `build/app-icons/default.png`。
 *
 * 为什么需要这一步：`build/app-icons/` 里只有非出厂图标的母版，出厂图标（`default`）一直
 * 只有设置页预览图 `src/renderer/domains/settings/assets/app-icons/default.png`。于是
 * `app-icon-service.ts` 回退到 `build/icon.ico` 时读不到它，Windows 托盘图标也没有可派生
 * 的源头（见 `build-tray-icons.mjs`）。这里把预览图放大成 512 母版补上，让「出厂图标」和
 * 其它图标一样有一份可打包的母版。
 *
 * 幂等：已有母版就跳过，避免每次构建都重写一个二进制资源。
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const projectRoot = join(import.meta.dirname, "..");
const previewPath = join(projectRoot, "src", "renderer", "domains", "settings", "assets", "app-icons", "default.png");
const buildIconsDir = join(projectRoot, "build", "app-icons");
const targetPath = join(buildIconsDir, "default.png");

/** 与其它图标母版一致：512×512。 */
const MASTER_SIZE = 512;

async function main() {
	if (existsSync(targetPath)) {
		console.log(`[build-default-app-icon] ${targetPath} already exists`);
		return;
	}
	mkdirSync(buildIconsDir, { recursive: true });
	// 预览图就是出厂图标本体（满铺方形，靠渲染层裁超椭圆），放大到母版尺寸即可。
	// 用最近邻：像素块字形的边缘必须是硬的，插值会在 16px 下灰成两行。
	await sharp(previewPath).resize(MASTER_SIZE, MASTER_SIZE, { kernel: "nearest" }).png().toFile(targetPath);
	console.log(`[build-default-app-icon] wrote ${targetPath}`);
}

await main();
