# 快速开始

<p align="center"><a href="QUICKSTART.md">English</a> · <b>简体中文</b></p>

两条路：安装现成构建，或从本仓库跑桌面应用。

## 直接使用

macOS、Windows、Linux 安装包：

**→ [www.openvetta.com/download](https://www.openvetta.com/download)**

官方安装包发布在官网 CDN。本仓库提供源码。安装后引导会带你配置模型（BYOK）和权限。产品文档：[docs.openvetta.com](https://docs.openvetta.com)。

从源码检出得到的是 **lite** 构建：无 Vetta 登录、无订阅，密钥留在本机。官方安装包可能是 **full** 构建。两种形态见[构建模式](docs/desktop/build-modes.md)。

### NixOS

启用 flakes 后，可在仓库根目录运行或安装官方 x86_64 AppImage。

```bash
nix run .#vetta          # 临时运行
nix profile add .#vetta  # 安装并添加应用菜单入口（Nix 2.30 及以上）
```

使用 Nix 2.30 之前的版本时，请用 `nix profile install .#vetta` 安装。

要在系统中注册 `.vettapkg` 文件和 `vetta://` 链接，在 flake 中设置 `inputs.open-vetta.url = "github:openvetta/open-vetta/dev";`，并在可访问 `inputs` 的 NixOS 模块中添加软件包。

```nix
environment.systemPackages = [ inputs.open-vetta.packages.x86_64-linux.vetta ];
```

通过 profile 安装后，先更新本地仓库，再运行 `nix profile upgrade vetta`。通过系统配置安装时，更新 `open-vetta` flake 输入并重建 NixOS。

## 从源码开发

需要 **Bun 1.3+** 和 **Node 20+**。支持 macOS、Windows、Linux。

```bash
git clone https://github.com/openvetta/open-vetta.git
cd open-vetta
git checkout dev
bun install
```

### 桌面应用

```bash
cd apps/desktop
bun run dev
```

会同时启动 Vite renderer、主题开发服务器和 Electron。数据目录是 `~/.vetta-dev`，不会动已安装应用的 `~/.vetta`。

| 命令 | 数据根 | 什么时候用 |
|---|---|---|
| `bun run dev` | `~/.vetta-dev` | 默认沙箱 |
| `bun run dev:home` | `~/.vetta` | 希望开发构建读写真实用户数据 |
| `bun run dev:home --pure` | `~/.vetta` | 同上，但不开插件热更新；不改插件时可省约 2GB 内存 |

仓库**根目录**的 `bun run dev` 只监视核心库，不会启动应用。

### 文档站

```bash
bun run --cwd apps/docs-site dev
```

默认 `http://127.0.0.1:4321`。公开文档在 `apps/docs-site/content/docs/`。

### 实际会跑的检查

```bash
bun run check:quick        # 对改动文件跑 Biome + 架构守卫
bun run check              # 开 PR 前：lint + 类型 + 守卫
bun run test:pkg ai        # 单包；`bun run test:pkg --list` 查看包名
```

不要直接跑 `bun test`。Windows 上会用错 runner；请用 `bun scripts/quality/run-vitest.mjs --run <file>` 或 `bun run test:pkg`。

打包、环境变量和 lite/full 开关：[构建模式](docs/desktop/build-modes.md)。贡献地图和 PR 门槛：[CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md)。
