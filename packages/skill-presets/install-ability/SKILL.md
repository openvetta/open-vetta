---
name: install-ability
description: Install plugins, Skills, and MCP servers into this Vetta app. Use when the user asks to install a plugin, install from the capability market, add or configure an MCP server, or add a skill (e.g. "install plugin", "装一个插件", "加一个 MCP server", "装个 skill"), or when an installed plugin has not taken effect, needs a reload, or has a pending version that was not applied. Not for npm dependencies, IDE plugins, or browser extensions; not for developing a plugin (use plugin-dev) or authoring a Skill (use create-skill).
metadata:
  version: 1.0.0
  author: Vetta
  category: 开发
---

# Install capabilities in Vetta

Vetta has three kinds of capability, and each installs a different way. **Classify first, then act.**

| What the user gives you | Type | Install path |
| --- | --- | --- |
| An npm package name, a `.zip`, an http(s) zip link, or a local plugin project directory | Plugin | `vetta-plugin-cli add`, then `reload` if needed (§2) |
| A plugin entry in the capability market | Plugin | Guide the user to install it from the capability market page (§2.6) |
| A skill in the capability market (has a slug) | Skill | `skills.manage install-from-market` (§3) |
| A SKILL.md the user wrote or one from a repository | Skill / scene | Hand off to the `create-skill` skill (§3.2) |
| A `command` + `args`, or an MCP http URL | MCP | Decide the scope first (§1.1), then `mcp.manage upsert` (§4) |

When the type is unclear, **ask the user first**. Do not guess the type from a package name: `@modelcontextprotocol/server-*` on npm is an MCP server, not a Vetta plugin.

## 1. Before anything else

- **Act only when the user explicitly asks to install.** A missing tool in the current task is not a reason to install a capability on your own.
- Every write operation shows a host approval prompt. If the user rejects it, **stop and report it as it is**. Do not reach the same effect another way.
- **Never edit the registries directly**: `~/.vetta/plugins/`, `~/.vetta/plugins-manifest.json`, `~/.vetta/skills-manifest.json` (the market-installed part), and `~/.vetta/agent/mcp.json` are maintained by the host. Hand edits fall out of sync with the host's state.
- The install source comes from the user. Before installing a third-party zip or http link, read the source back to the user once to confirm it.
- **Inspect what is installed only through the query actions** (`mcp.query` / `skills.query` / `plugins.query`). Do not read config files such as `~/.vetta/agent/mcp.json`: they can hold plaintext secrets, and reading them puts the secrets into the conversation and sends them to the model provider. The query actions return secret fields redacted.

### 1.1 Which scope to install into

MCP servers can live in two scopes: **global** (`~/.vetta/agent/mcp.json`, available in all of the user's projects) or **project** (`<project root>/.vetta/mcp.json`, active only in that project; the file lives in the repository and can be committed for the team). Settle the scope before installing; do not pick it for the user by default:

| What the user says | Scope |
| --- | --- |
| "this project / this repo / for the team / commit it to the repo" | project |
| "just for me / all my projects / global / from now on" | global |
| Unclear, and the current session has a project directory | **Ask** once: install globally, or only into the current project (`<project root>`)? |
| No project directory (plain chat) | global, no need to ask |

- When asking, state the difference: global affects only the user; project scope writes `.vetta/mcp.json` into the repository, so teammates who pull it will start the server too.
- If the user has already been clear, **do not ask again**; use the scope they named.
- **Plugins are global only**; no need to ask. **Capability market skills can currently only be installed globally** too (`install-from-market` has no scope). If the user explicitly wants it for this project only, explain the limitation as it is and let them choose: install globally, or write a project skill themselves (hand off to `create-skill`).
- Use the current session's working directory (absolute path) as the project root.

## 2. Plugins

### 2.1 Commands

```bash
npx @vetta-org/plugin-cli add <npm-package|./local.zip|https://…/x.zip|.>
npx @vetta-org/plugin-cli reload <plugin-id>
```

`.` means "the current plugin project" (it is packed first). Add `--json` to make the result easy to parse.

The CLI does not write to the plugin directory itself. It hands the request to the running host, which validates, asks for approval, and installs. npm packages are downloaded with lifecycle scripts disabled, and only the archive declared in `package.json#vetta.archive` is extracted.

### 2.2 Reload after installing (the core of this skill)

- **First install**: the host enables the plugin directly and prints `Installed <id>@<version>.` That is the end.
- **Upgrading an installed plugin**: the host parks the new version as **pending** and prints

  ```
  Installed <id>@<old>. Update <new> is pending reload. Run `vetta-plugin-cli reload <id>` to apply it.
  ```

  At this point the plugin **is still running the old code**. The install is not finished; reload right away:

  ```bash
  npx @vetta-org/plugin-cli reload <plugin-id>
  ```

What to check under `--json` (do not rely on the human-readable text):

| Field | Meaning | Action |
| --- | --- | --- |
| `result.plugin.pendingVersion` is non-empty | A new version is waiting to be applied | **Must** `reload` |
| `reload` returns `plugin.activeVersion` | The version now in effect | Should equal the version just installed; otherwise report the anomaly |

Reload goes through the same host approval flow as the UI. The new version takes effect only after the user confirms.

### 2.3 Hot reload is the exception

When changing an **installed plugin**, or when the target is a project under development, first run `plugins.query` → `get <id>`:

- The result contains `devWatch` → hot reload is on, and the plugin reloads automatically after a successful source build. **Do not** reload and do not reinstall.
- No `devWatch` → follow the normal flow in §2.1 / §2.2.

For development iteration (not installation) you can turn on hot reload directly: run `npx @vetta-org/plugin-cli watch` in the plugin project directory, and `--stop` to turn it off.

### 2.4 Equivalent calls without the CLI

```json
plugins.manage {"operation":"install-from-url","url":"https://…/x.zip"}
plugins.manage {"operation":"reload","id":"<plugin-id>"}
```

For a local path, use `install-from-path` (the zip's absolute path + `"enable": true`).

### 2.5 Exit codes

`0` success · `2` bad arguments · `3` cannot reach the host (Vetta is not running, or `VETTA_CONFIG_DIR`/`VETTA_HOME` points at another environment) · `4` the host refused (permissions, id conflict, system plugins cannot be overwritten) · `5` other failures. On `3`, first ask the user to confirm the Vetta desktop app is running in the foreground; do not keep retrying.

### 2.6 Plugins in the capability market

There is no agent-side action that installs a market plugin by slug. Open the capability market page with `navigation.open` and let the user click Install; afterwards verify as in §2.7.

### 2.7 Verify

`plugins.query` → `{"operation":"get","id":"<id>"}`. Confirm `enabled === true`, `activeVersion` is the target version, and `pendingVersion` is absent.

## 3. Skills and scenes

### 3.1 From the capability market

```json
skills.manage {"operation":"install-from-market","type":"skill","slug":"<slug>"}
```

`type` is `"skill"`. **If you are not sure of the slug, do not guess**: open the capability market with `navigation.open`, let the user pick, and install with the exact slug.

Market skills always install globally (see §1.1). Skills need no reload; they appear on the Abilities page once installed. Verify with `skills.query {"operation":"manifest"}`: the target name is in the list and `enabled: true`.

### 3.2 Local skills or skills the user wrote

Do not hand-build directories and manifests here. Follow the `create-skill` skill (global `~/.vetta/skills/<name>/`, project `<root>/.vetta/skills/<name>/`, and plugin `agent/skills/<name>/` each register differently).

### 3.3 Enable, disable, uninstall

```json
skills.manage {"operation":"set-enabled","name":"<name>","enabled":false}
skills.manage {"operation":"uninstall","name":"<name>"}
```

Before uninstalling, check the real `type` with `skills.query manifest`; the host rejects a mismatched type outright.

## 4. MCP servers

```json
mcp.manage {"operation":"upsert","name":"filesystem",
  "data":{"command":"npx","args":["-y","@modelcontextprotocol/server-filesystem","/abs/dir"]}}

mcp.manage {"operation":"upsert","name":"remote",
  "data":{"type":"http","url":"https://example.com/mcp","headers":{"Authorization":"Bearer …"}}}

mcp.manage {"operation":"upsert","name":"docs","scope":"project","cwd":"/abs/project",
  "data":{"command":"npx","args":["-y","docs-mcp"],"env":{"DOCS_TOKEN":"${DOCS_TOKEN}"}}}
```

- The default is stdio; a remote server must say `"type":"http"` explicitly (Streamable HTTP, **preferred**). Use `"type":"sse"` only when the server's docs say it offers only an SSE endpoint, or the user gave a `.../sse` address (a legacy transport, deprecated upstream and kept only for compatibility); do not default to sse "to be safe". Optional fields: `env`, `cwd`, `disabled`, `autoApprove`, `startupTimeout`, `debug`.
- **The scope comes from §1.1** and goes in `scope` (`global` | `project`). Omitting it means `global`. `scope:"project"` **must** come with the project root `cwd` (absolute path); otherwise the call is rejected rather than silently falling back to global. Note that this `cwd` is the project root, while `data.cwd` is the server process's working directory; do not mix them up.
- **Get secrets only from the user**, put them in `env` / `headers`, and do not echo them in the chat. **Project files go into the repository**, so with `scope:"project"` always write secrets as `${VAR}` references (e.g. `"DOCS_TOKEN":"${DOCS_TOKEN}"`) and tell the user to put the real value in an environment variable; never write plaintext into project files. Only the global file stays on the user's machine, so only there may the user type secrets into the approval prompt.
- `upsert` overwrites an entry with the same name. Use it to update a config; do not remove and re-add.
- Before installing, run `mcp.query {"operation":"list","cwd":"<project root>"}`. It lists global and project servers together, tagged with `scope`, so you can spot name clashes. Entries from the project root's `.mcp.json` carry `readOnly:true`: that file is maintained by other tools, **Vetta never rewrites it**, and `mcp.manage` cannot change it. To change it, ask the user to edit that file directly.
- Verify with `mcp.query {"operation":"get","name":"<name>","scope":"…","cwd":"…"}` (secret fields are redacted). **Do not launch the user's executable on your own to probe a handshake**: if `get` returns the config, the install is done; whether it connects is known only after the host reconnects. Only when the user asks you to troubleshoot, or the tool really fails to start, run `command args` once in a terminal to see the error and then fix the config; do not keep retrying with upsert.
- Disable / delete with `mcp.manage set-enabled` / `remove`. With `cwd` but no `scope`, the server is located by name; if the global and project scopes hold the **same name**, `scope` is required or the call errors. In that case ask the user which one to change; do not guess for them.
- Tools from a newly installed MCP server may not appear in the **current session** until the host reconnects. That is not an install failure; do not reinstall to make the tools show up.

## 5. Report

When the install is done, tell the user: what type was installed, **which scope it went into (global, or which project's `.vetta/mcp.json`)**, the id/name and version, **whether a reload ran and the activeVersion after it**, the verification result, and any step the user rejected or that could not run. Do not report "install request submitted" as "installed successfully".
