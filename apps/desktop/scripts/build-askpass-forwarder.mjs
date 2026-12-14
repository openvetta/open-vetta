/**
 * 编译 Windows 的 askpass 转发器。
 *
 * 为什么需要它：Windows 的 `ssh.exe` 用 CreateProcess 直接启动 `SSH_ASKPASS` 指向的文件，
 * 中间没有 shell。`.sh` 不是可执行格式、`.cmd` 需要 shell 解释、`VAR=1 cmd` 不是合法命令、
 * 直接拿 Electron 本体当入口会把提示文本当成脚本路径。所以只能是一个真正的 `.exe`。
 * 详见 `src/main/ssh/askpass-forwarder/main.go`。
 *
 * 输出 `build/askpass/vetta-askpass.exe`，进版本库（与 tray 图标同样处理），打包时随
 * Windows 资源带进去。运行 `bun run build:askpass` 重新生成。
 */
import { execFile } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

const projectRoot = join(import.meta.dirname, "..");
const sourceDir = join(projectRoot, "src", "main", "ssh", "askpass-forwarder");
const outputDir = join(projectRoot, "build", "askpass");
const outputPath = join(outputDir, "vetta-askpass.exe");

async function main() {
	mkdirSync(outputDir, { recursive: true });
	await run("go", ["build", "-trimpath", "-ldflags", "-s -w", "-o", outputPath, "."], {
		cwd: sourceDir,
		// 只用标准库，关掉 CGO 才能得到不依赖任何运行时的单文件。
		// 固定 windows/amd64：转发器只在 Windows 上被用到，构建它的机器可以是任意平台
		// （Go 交叉编译不需要额外工具链）。
		env: { ...process.env, CGO_ENABLED: "0", GOOS: "windows", GOARCH: "amd64" },
	});
	console.log(`[build-askpass] wrote ${outputPath}`);
}

try {
	await main();
} catch (error) {
	// 清掉可能写了一半的产物，免得后续打包把坏文件带进去。
	rmSync(outputPath, { force: true });
	throw new Error(
		`[build-askpass] go build failed: ${error instanceof Error ? error.message : String(error)}. ` +
			"Go 1.25+ 需要在本机 PATH 上。",
	);
}
