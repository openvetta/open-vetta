# 贡献者卡片

官网贡献墙和每位贡献者的卡片页，数据由这里的脚本从 `main` 的 git 历史自动生成，用 Ed25519 签名后发布到孤儿分支 `contributor-cards`。官网（另一个仓库）只读取该分支的 JSON。

## 它做什么

`.github/workflows/contributor-cards.yml` 在以下时机运行：push 到 `main`、每 6 小时一次（兜底）、手动触发。

1. 在 `origin/main` 上执行 `git log`，按 GitHub 用户 ID 汇总每个人的提交数，机器人不计。
2. 编号只追加：已在 `registry.json` 的人保持原编号，新人按首次提交的先后取 `max(no)+1`。
3. 用密钥 `CARD_SIGNING_KEY` 给每张卡签防伪码（seal），再用内置公钥校验一遍。
4. 只有文件内容有变化时，才向 `contributor-cards` 分支追加一个提交（普通 push，不 force）。CI 从不写 `main`。

分支根目录的文件：

| 文件 | 内容 |
| --- | --- |
| `registry.json` | 只追加的编号账本。条目写入后不再改动（首次提交、加入日期都冻结） |
| `identities.json` | 邮箱到 GitHub 身份的缓存，每个新邮箱只查一次 API |
| `cards.json` | 官网渲染用的卡片，含 `seal` |
| `commits.json` | 每张卡最近最多 100 条提交，新的在前 |

签名内容为 `open-vetta/contributor-card/v3`、`issuer`、`user`、`no`、`tier`、`first` 六行。只有这几项受签名保护，`handle`、`commits`、`since` 和提交列表会随每次运行更新。

## 新贡献者如何出现

不需要任何手工步骤。提交合入 `main` 后，下一次运行就会给作者发卡。身份只认 GitHub：

- 邮箱形如 `ID+login@users.noreply.github.com`，本地解析出 ID 和用户名。
- 其他邮箱通过 `GET /repos/{repo}/commits/{sha}` 查一次作者，结果缓存进 `identities.json`。
- GitHub 查不到账号、或账号是 Bot 的邮箱，会被跳过并列在 job summary 里，不缓存，下次运行会再查。

## 升为核心成员

编辑本目录的 `core.json`，加入该用户的 GitHub 数字 ID，合入 `main`。下一次运行里该用户的 `tier` 变为 `core`，**seal 会随之变化**（`tier` 在签名内）。其他签名字段不变。

## 轮换密钥

1. 生成新的 Ed25519 密钥对，私钥保存为 PKCS#8 PEM：
   `openssl genpkey -algorithm ed25519 -out key.pem`，公钥原始 32 字节取
   `openssl pkey -in key.pem -pubout -outform DER | tail -c 32 | xxd -p -c 64`。
2. 更新仓库 secret `CARD_SIGNING_KEY` 为新私钥。
3. 更新 `cards.mjs` 里的 `CARD_PUBLIC_KEY_HEX`，以及官网仓库里的同名公钥常量。
4. 触发一次工作流。所有 seal 都会重新生成；旧公钥此后无法验证新卡，因此第 2 到 4 步要一起上线。

私钥只通过环境变量传入，不要写进仓库、日志或输出目录。

## 本地运行

先 `git fetch origin --tags`，再：

```sh
CARD_SIGNING_KEY="$(cat /path/to/key.pem)" GITHUB_TOKEN="$(gh auth token)" \
  node scripts/contributor-cards/generate.mjs --data-dir /tmp/cards-data --ref origin/main
node scripts/contributor-cards/generate.mjs --verify /tmp/cards-data
```

`--data-dir` 里已有的 `registry.json` 和 `identities.json` 会被读取并追加；传一个空目录等于从头开始。`--verify` 用内置公钥检查 `cards.json` 的每个 seal，输出 `N/M seals valid`，有不匹配时逐条列出并以非零码退出。

测试：`bun scripts/quality/run-vitest.mjs --run scripts/contributor-cards/cards.test.mjs`。
