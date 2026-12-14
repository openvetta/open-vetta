import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { findGitBash } from "./git-bash-locator.js";
import { classifyNodeShell, findExecutableOnPath, type NodeShellKind } from "./node-shell.js";

/**
 * 设置页要展示的一个 shell 候选。
 *
 * `kind` 与 {@link classifyNodeShell} 同一套分类，界面据此决定参数与提示；
 * `path` 是可直接写进 `shellPath` 的值。
 */
export interface ShellCandidate {
	readonly path: string;
	readonly kind: NodeShellKind;
	/** 界面上认得出这个壳的名字，例如 `Git Bash`。 */
	readonly name: string;
	/**
	 * 同一种壳的区分名，例如 `PowerShell 7` 与 `Windows PowerShell 5.1`。
	 *
	 * 一台机器上同时装着 pwsh 7 和 Windows PowerShell 是常态，两者都叫 `PowerShell`
	 * 的下拉用户根本没法选。`name` 保持短名给别处用，界面显示 `qualifier ?? name`。
	 */
	readonly qualifier?: string;
	readonly version?: string;
}

export interface DetectShellCandidatesOptions {
	readonly platform?: NodeJS.Platform;
	readonly env?: NodeJS.ProcessEnv;
	readonly fileExists?: (path: string) => boolean;
	readonly findExecutable?: (command: string, platform: NodeJS.Platform) => string | undefined;
	readonly run?: (file: string, args: readonly string[]) => { status: number | null; stdout: string };
}

/**
 * 各家族的显示名。分类器不认识的名字落回路径，界面不编造。
 *
 * 一律用「用户怎么称呼它」而不是官方全名：`cmd` 比 `Command Prompt` 更广为人知，
 * 尤其对中文用户；同理没人说 GNU Bourne-Again Shell，都说 Git Bash。
 *
 * POSIX 家族按文件名取名：`posix` 只说明参数怎么传，zsh 和 bash 不能都叫 Bash。
 */
function displayName(path: string, kind: NodeShellKind, platform: NodeJS.Platform): string {
	if (kind === "powershell") return "PowerShell";
	if (kind === "cmd") return "cmd";
	if (kind !== "posix") return path;
	const name = basename(path.replace(/\\/g, "/")).replace(/\.exe$/i, "");
	if (name.toLowerCase() !== "bash") return name;
	return platform === "win32" && /git/i.test(path) ? "Git Bash" : "Bash";
}

/**
 * 让同种壳可区分：主版本号就够（7 vs 5.1），不必上完整版本串。
 *
 * 只对会撞名的家族生效。Git Bash 与 cmd 一台机器上通常只有一份，加主版本号反而啰嗦。
 */
function displayQualifier(name: string, version: string | undefined): string | undefined {
	if (!version) return undefined;
	// 只取 `major` 或 `major.minor`：`5.1.26100.1882` 里的后两段是构建号，界面上没有信息量。
	const short = /^(\d+(?:\.\d+)?)/.exec(version)?.[1];
	const major = /^(\d+)/.exec(version)?.[1];
	if (!short || !major) return undefined;
	if (name === "PowerShell") {
		// pwsh 7 之后主版本都 >= 7；Windows PowerShell 停在 5.1。按版本号判，不按路径猜。
		return Number(major) >= 7 ? `PowerShell ${major}` : `Windows PowerShell ${short}`;
	}
	if (name === "cmd") return undefined;
	// 多个 bash 共存时（系统 bash + Git Bash）也要能分开。
	return name === "Bash" ? `Bash ${major}` : undefined;
}

/**
 * 问一次版本号。取不到不算失败：候选仍然可用，只是界面上少一行版本。
 *
 * `--version` 在四个家族里都成立（bash、pwsh、powershell、cmd 都支持），所以不必按种类
 * 分派。但它吐出来的是一整行营销式输出，长度和内容各家都不一样：
 *
 * - bash：`GNU bash, version 5.2.37(1)-release (x86_64-pc-msys)` + 版权行
 * - cmd：`Microsoft Windows [版本 10.0.26100.4946]`（本地化，中文系统上是「版本」）
 * - pwsh / powershell：`PowerShell 7.6.11` 或一整个表格
 *
 * 所以这里只留版本号本身。原样透传会让设置页下拉每项长度差一倍、cmd 那行还夹着中文
 * 方括号，既读不出重点也排不齐。
 */
function probeVersion(run: NonNullable<DetectShellCandidatesOptions["run"]>, path: string): string | undefined {
	try {
		const result = run(path, ["--version"]);
		if (result.status !== 0) return undefined;
		return extractVersion(result.stdout);
	} catch {
		return undefined;
	}
}

/** 从各家 `--version` 输出里抠出可读的版本号；抠不出就返回 undefined，界面不显示版本。 */
export function extractVersion(output: string): string | undefined {
	for (const rawLine of output.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line) continue;
		// cmd 形如 `Microsoft Windows [版本 10.0.26100.4946]` / `[Version 10.0.26100.4946]`。
		const bracketed = /[[(](?:版本|version)\s+([\d.]+)[\])]/i.exec(line);
		if (bracketed?.[1]) return bracketed[1];
		// bash 的 `version 5.2.37(1)-release`：取到补丁号为止，后面的 release 架构是噪音。
		const labelled = /\bversion\s+(\d+(?:\.\d+)*)/i.exec(line);
		if (labelled?.[1]) return labelled[1];
		// pwsh / powershell 的 `PowerShell 7.6.11`：首行只有版本号。
		const bare = /\b(\d+(?:\.\d+)+)\b/.exec(line);
		if (bare?.[1]) return bare[1];
		// 首行完全没有版本号（例如版权声明），继续看下一行。
	}
	return undefined;
}

function defaultRun(file: string, args: readonly string[]): { status: number | null; stdout: string } {
	try {
		const result = spawnSync(file, [...args], { encoding: "utf8", timeout: 5_000, windowsHide: true });
		return { status: result.status, stdout: result.stdout ?? "" };
	} catch {
		return { status: null, stdout: "" };
	}
}

/**
 * 枚举这台机器上可用的命令 shell。
 *
 * 顺序就是推荐顺序。Windows：pwsh 7 → Windows PowerShell → Git Bash → cmd。Git Bash 排在
 * cmd 前面是因为一旦用户装了它，通常就是想要 POSIX 语法；而 cmd 是最后的兜底，几乎永远存在。
 * macOS：zsh 在前，它是系统默认的登录 shell；其他系统 bash 在前。
 *
 * 同一路径只出现一次（例如 `VETTA_BASH` 与 `where git` 反推可能指向同一个 bash.exe）。
 */
export function detectShellCandidates(options: DetectShellCandidatesOptions = {}): ShellCandidate[] {
	const platform = options.platform ?? process.platform;
	const env = options.env ?? process.env;
	const fileExists = options.fileExists ?? existsSync;
	const findExecutable = options.findExecutable ?? findExecutableOnPath;
	const run = options.run ?? defaultRun;

	const paths: string[] = [];
	const push = (path: string | undefined): void => {
		if (!path || !fileExists(path)) return;
		if (paths.some((existing) => existing.toLowerCase() === path.toLowerCase())) return;
		paths.push(path);
	};

	if (platform === "win32") {
		push(findExecutable("pwsh.exe", platform));
		push(findExecutable("powershell.exe", platform));
		push(
			findGitBash({
				platform,
				env,
				fileExists,
				findExecutables: (command) => collect(findExecutable, command, platform),
			}),
		);
		push(findExecutable("cmd.exe", platform));
	} else {
		// POSIX 上用户 shell 已经由 $SHELL 决定，这里只列出常见候选供显式覆盖。
		if (platform === "darwin") push(findExecutable("zsh", platform));
		push(findGitBash({ platform, env, fileExists }));
		push(findExecutable("bash", platform));
		push(findExecutable("zsh", platform));
	}

	return paths.map((path) => {
		const kind = classifyNodeShell(path);
		const version = probeVersion(run, path);
		const name = displayName(path, kind, platform);
		const qualifier = displayQualifier(name, version);
		return { path, kind, name, ...(qualifier ? { qualifier } : {}), ...(version ? { version } : {}) };
	});
}

/** 把 `where`/`which` 的单次查找包装成定位器要的「全部命中」。 */
function collect(
	findExecutable: (command: string, platform: NodeJS.Platform) => string | undefined,
	command: string,
	platform: NodeJS.Platform,
): readonly string[] {
	const found = findExecutable(command, platform);
	return found ? [found] : [];
}
