const INHERITED_ENV_KEYS = [
	"PATH",
	"Path",
	"PATHEXT",
	"SystemRoot",
	"SYSTEMROOT",
	"WINDIR",
	"COMSPEC",
	"TEMP",
	"TMP",
	"TMPDIR",
	"HOME",
	"USERPROFILE",
	"APPDATA",
	"LOCALAPPDATA",
	"LANG",
	"LC_ALL",
	"TERM",
	"NO_COLOR",
	// 托管 Node 运行时的 npm 配置（RuntimeManager.applyEnv 写在主进程 process.env 上）。
	// 不带上这几个键，插件里的 `npm install` 就会绕过配置的镜像源与共享缓存，回落到
	// 默认 registry —— vetta-ui-design 的设计引擎首次装依赖会因此慢上数倍。
	"npm_config_registry",
	"npm_config_cache",
	"npm_config_prefix",
	"npm_config_userconfig",
	"NPM_CONFIG_USERCONFIG",
	// 代理配置。gh、git、curl 等 CLI（尤其 Go 写的 gh）只读环境变量里的代理，不读系统代理；
	// 主进程的启动环境与 Vetta「应用代理」（proxy-runtime 的 applyProxyEnv）都写在 process.env 上，
	// 不透传这几个键，插件子进程就会直连并在代理环境下失败（如 GitHub 工作台连不上 api.github.com）。
	"HTTP_PROXY",
	"http_proxy",
	"HTTPS_PROXY",
	"https_proxy",
	"ALL_PROXY",
	"all_proxy",
	"NO_PROXY",
	"no_proxy",
] as const;

/** 代理变量大小写两种写法都有工具认，同一个变量的两种写法必须当成一个来处理。 */
const PROXY_VARIABLES: ReadonlySet<string> = new Set(["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"]);

export function createPluginCommandEnvironment(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
	// 插件指定了某个代理变量时，继承来的另一种写法也要去掉：curl 与 git 优先认小写，Go 优先
	// 认大写，Windows 按大小写不敏感去重后只留大写，留着就会盖掉插件的值。
	const overriddenProxyVariables = new Set(
		Object.keys(overrides)
			.map((key) => key.toUpperCase())
			.filter((name) => PROXY_VARIABLES.has(name)),
	);
	const environment: NodeJS.ProcessEnv = {};
	for (const key of INHERITED_ENV_KEYS) {
		if (overriddenProxyVariables.has(key.toUpperCase())) continue;
		const value = process.env[key];
		if (value !== undefined) environment[key] = value;
	}
	return { ...environment, ...overrides };
}
