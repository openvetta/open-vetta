#!/usr/bin/env node

/**
 * 发布说明的唯一寻址入口：版本号 → `.github/release-notes/v<version>.md`。
 *
 * 发布流水线拿它做两件事：质量阶段校验文件存在且已按双语格式定稿（缺了就早早失败，
 * 而不是等到签名、公证、四个平台都跑完才发现没有正文可发），发布阶段解析出路径喂给
 * `gh release create --notes-file`。
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { releaseNoteImages, validateReleaseNotes } from "./release-notes-format.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const RELEASE_NOTES_DIR = ".github/release-notes";
/** 配图的本地暂存处（已 gitignore）：发版后上传为 Release 附件，不进仓库。 */
const RELEASE_IMAGES_DIR = `${RELEASE_NOTES_DIR}/images`;
/** 更新弹窗里每个用户都要下载，单张控制在这个量级；像素风/界面截图用无损 WebP 通常不到 200KB。 */
export const RELEASE_IMAGE_MAX_BYTES = 1024 * 1024;

export function desktopVersion(root = repositoryRoot) {
	const manifest = JSON.parse(readFileSync(join(root, "apps/desktop/package.json"), "utf8"));
	const version = manifest.version;
	if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
		throw new Error(`Invalid desktop version in apps/desktop/package.json: ${String(version)}`);
	}
	return version;
}

export function releaseNotesPath(version) {
	if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid release version: ${version}`);
	return `${RELEASE_NOTES_DIR}/v${version}.md`;
}

export function releaseNotesMissingMessage(version) {
	return [
		`Missing release notes for v${version}: ${releaseNotesPath(version)}`,
		"每个版本都要有发布说明——它就是 GitHub Release 的正文。",
		`新建 ${releaseNotesPath(version)}，写法见 ${RELEASE_NOTES_DIR}/README.md。`,
	].join("\n");
}

/** 存在则返回相对仓库根的路径，缺失时抛出可直接给人看的说明。 */
export function requireReleaseNotes(version, root = repositoryRoot) {
	const path = releaseNotesPath(version);
	if (!existsSync(join(root, path))) throw new Error(releaseNotesMissingMessage(version));
	return path;
}

/**
 * 发布状态标记：标题下一行的一条 HTML 注释。文件会原样作为 GitHub Release 正文，
 * 注释在页面上不显示，却能让人和 agent 不再靠猜 tag 判断「这个版本发没发」。
 * 没有标记的旧文件一律当作已发布：漏标只会拦住发版，不会让人往已发布的说明里续写。
 */
const STATUS_PATTERN = /^<!-- release-status: (unreleased|released(?: (\d{4}-\d{2}-\d{2}))?) -->$/m;

export const unreleasedMarker = () => "<!-- release-status: unreleased -->";
export const releasedMarker = (date) => `<!-- release-status: released ${date} -->`;

/** @returns {{ state: "unreleased" | "released" | "unmarked", date: string | null }} */
export function parseReleaseStatus(text) {
	const match = STATUS_PATTERN.exec(text);
	if (!match) return { state: "unmarked", date: null };
	if (match[1] === "unreleased") return { state: "unreleased", date: null };
	return { state: "released", date: match[2] ?? null };
}

export function readReleaseStatus(version, root = repositoryRoot) {
	return parseReleaseStatus(readFileSync(join(root, requireReleaseNotes(version, root)), "utf8"));
}

/** 发版前的校验：文件存在，且明确标着还没发布。 */
export function requireUnreleasedNotes(version, root = repositoryRoot) {
	const path = requireReleaseNotes(version, root);
	const status = parseReleaseStatus(readFileSync(join(root, path), "utf8"));
	if (status.state === "unreleased") return path;
	const why =
		status.state === "released"
			? `已于 ${status.date ?? "某日"} 发布`
			: "没有 release-status 标记，按已发布处理";
	throw new Error(
		[
			`v${version} ${why}，不能再发一次：${path}`,
			"要发新版本，先用 node scripts/release/release-version.mjs --start-next 开下一个版本。",
		].join("\n"),
	);
}

/**
 * 发版前的定稿门禁：文件存在、标明未发布，且通过双语格式校验。
 * 只查「写没写对」，不查「写得好不好」——后者由发版时的人确认。
 */
export function checkReleaseNotes(version, root = repositoryRoot) {
	const path = requireUnreleasedNotes(version, root);
	const { problems } = validateReleaseNotes(readFileSync(join(root, path), "utf8"), { version });
	if (problems.length > 0) {
		throw new Error(
			[
				`发布说明还没定稿：${path}`,
				...problems.map((problem) => `- ${problem}`),
				`写法见 ${RELEASE_NOTES_DIR}/README.md。`,
			].join("\n"),
		);
	}
	return path;
}

export function releaseImagesDir(version) {
	if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid release version: ${version}`);
	return `${RELEASE_IMAGES_DIR}/v${version}`;
}

/**
 * 说明里引用的每张配图都要在本地暂存处找得到、且不超过体积上限。
 * 返回 { images, problems }：images 带上绝对路径与字节数，problems 可直接给人看。
 */
export function inspectReleaseImages(version, root = repositoryRoot, text = undefined) {
	const notes = text ?? readFileSync(join(root, requireReleaseNotes(version, root)), "utf8");
	const dir = releaseImagesDir(version);
	const images = [];
	const problems = [];
	for (const image of releaseNoteImages(notes)) {
		const relative = `${dir}/${image.name}`;
		const path = join(root, relative);
		if (!existsSync(path)) {
			problems.push(`配图 ${image.name} 在说明里引用了，但本地没有 ${relative}`);
			continue;
		}
		const bytes = statSync(path).size;
		if (bytes > RELEASE_IMAGE_MAX_BYTES) {
			problems.push(`配图 ${relative} 有 ${Math.round(bytes / 1024)}KB，超过 ${RELEASE_IMAGE_MAX_BYTES / 1024}KB；转成 WebP（cwebp -lossless 或 -q 85）再放`);
		}
		images.push({ ...image, path, bytes });
	}
	return { images, problems };
}

function runGh(args) {
	execFileSync("gh", args, { stdio: "inherit" });
}

async function urlReachable(url) {
	for (let attempt = 0; attempt < 3; attempt += 1) {
		try {
			const response = await fetch(url, { method: "HEAD", redirect: "follow" });
			if (response.ok) return true;
		} catch {}
		await new Promise((done) => setTimeout(done, 2000));
	}
	return false;
}

/**
 * 发版后把配图传成 Release 附件，再逐个确认地址能打开。没引用配图时什么都不做。
 * Release 由流水线建好之后才能上传；在那之前应用里图片地址 404，按没图处理，不影响正文。
 */
export async function uploadReleaseImages(version, { root = repositoryRoot, github = runGh, reachable = urlReachable } = {}) {
	const { images, problems } = inspectReleaseImages(version, root);
	if (problems.length > 0) throw new Error(problems.join("\n"));
	if (images.length === 0) return [];
	github(["release", "upload", `v${version}`, ...images.map((image) => image.path), "--clobber"]);
	const unreachable = [];
	for (const image of images) if (!(await reachable(image.url))) unreachable.push(image.url);
	if (unreachable.length > 0) throw new Error(`上传后仍打不开：\n${unreachable.join("\n")}`);
	return images;
}

/** 发版完成后把状态标记改成已发布。只接受明确标着 unreleased 的文件。 */
export function markReleased(version, date, root = repositoryRoot) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Invalid release date: ${date}`);
	const path = requireUnreleasedNotes(version, root);
	const full = join(root, path);
	const text = readFileSync(full, "utf8");
	writeFileSync(full, text.replace(STATUS_PATTERN, releasedMarker(date)));
	return path;
}

const today = () => new Date().toISOString().slice(0, 10);

function argValue(argv, flag) {
	const index = argv.indexOf(flag);
	if (index === -1) return undefined;
	const value = argv[index + 1];
	if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value`);
	return value;
}

async function main(argv) {
	const version = argValue(argv, "--version") ?? desktopVersion();
	// --images：发版前在本地核对配图都在、体积合规；--upload-images：Release 建好后上传配图。
	if (argv.includes("--images")) {
		const { images, problems } = inspectReleaseImages(version);
		if (problems.length > 0) throw new Error(problems.join("\n"));
		if (images.length === 0) console.log(`v${version} 没有配图`);
		for (const image of images) console.log(`${image.name}  ${Math.round(image.bytes / 1024)}KB  ${image.url}`);
		return;
	}
	if (argv.includes("--upload-images")) {
		const images = await uploadReleaseImages(version);
		console.log(images.length === 0 ? `v${version} 没有配图，无需上传` : `已上传 ${images.length} 张配图到 v${version}`);
		return;
	}
	if (argv.includes("--mark-released")) {
		const path = markReleased(version, argValue(argv, "--date") ?? today());
		console.log(`Marked v${version} as released: ${path}`);
		return;
	}
	if (argv.includes("--status")) {
		const status = readReleaseStatus(version);
		console.log(`v${version}: ${status.state}${status.date ? ` ${status.date}` : ""}`);
		return;
	}
	// --check 是发布流水线与定稿步骤共用的闸：存在、未发布、双语格式合规。
	if (argv.includes("--check")) {
		const path = checkReleaseNotes(version);
		console.log(`Release notes ready for v${version}: ${path}`);
		return;
	}
	console.log(requireReleaseNotes(version));
}

function isExecutedDirectly() {
	const invoked = process.argv[1];
	if (!invoked) return false;
	return fileURLToPath(import.meta.url).toLowerCase() === resolve(invoked).toLowerCase();
}

if (isExecutedDirectly()) {
	main(process.argv.slice(2)).catch((error) => {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	});
}
