# AgentKeep

[English](#english) · [中文](#中文)

---

## English

Save webpages and images as Markdown bookmarks — by just telling your AI agent.

AgentKeep is a skill for AI agents (Trae, Claude Code, Cursor, cloud agents, ...). When you say "bookmark this" / "收藏这个", your agent captures the link, writes a short note, and commits it to **your own GitHub repo** as plain Markdown. A git-native, agent-friendly "read later" / second brain.

### Features

- **Zero dependencies** — one Node.js script (`Node >= 18`, built-in fetch)
- Markdown output with frontmatter (title, url, tags, note, date)
- Images auto-downloaded into `assets/` and embedded in the note
- Idempotent: re-saving the same URL — even on a later day or with a different title — updates the original file in place
- **No secrets bundled** — every user brings their own repo + token

### How it works

1. The agent picks the URL from your message or conversation context (and asks if there's none)
2. The agent writes a 1–3 sentence note and tags based on the conversation
3. The agent runs `scripts/save.mjs`, which downloads images and commits via the GitHub Contents API
4. You get back the committed file's link

### Setup (one time, per user)

AgentKeep never ships credentials. Provide your own `BOOKMARK_REPO` + token:

| Environment | How to configure |
|---|---|
| Agent platform with env / secrets injection (recommended) | Set `BOOKMARK_REPO` and `BOOKMARK_TOKEN` in the platform's secrets settings — the token never appears in the chat |
| Local terminal | `export` them in your shell profile (e.g. `~/.zshrc`), then reopen the terminal |
| Cloud agent without env support | Write `~/.config/agentkeep/config.json` (override path via `BOOKMARK_CONFIG`), permission `600` |

Resolution order: environment variables first (`BOOKMARK_TOKEN` > `GITHUB_TOKEN`), then the config file. `BOOKMARK_TOKEN` is preferred over `GITHUB_TOKEN` because shared/CI environments often carry their own `GITHUB_TOKEN`.

Creating the token: GitHub → Settings → Developer settings → Fine-grained tokens. Grant it **exactly one repo** (your bookmark repo) with **Contents: Read and write** only; consider a short expiry. `BOOKMARK_REPO` format is `owner/repo`, and the repo must have at least one commit (e.g. a README) before first use — a completely empty repo returns 409.

### Usage

```bash
node scripts/save.mjs "https://example.com" \
  --note "why I kept it" --tags "design,inspiration" --title "Title"

# long or multi-line note via stdin
printf '%s' "$NOTE" | node scripts/save.mjs "$URL" --note -

# preview without touching GitHub
node scripts/save.mjs "https://example.com" --dry-run
```

In practice you just say "收藏 https://..." to your agent and it does the rest.

### CLI options

| Flag | Description |
|---|---|
| `--note "text"` / `--note -` | 1–3 sentence note; `-` reads from stdin |
| `--tags "a,b"` | 2–5 tags, comma separated |
| `--title "t"` | optional; hostname is used by default |
| `--type webpage\|image` | auto-detected from the URL extension by default |
| `--dry-run` | print the target file and content, no GitHub access |

### What lands in your repo

```
content/bookmarks/2026-12-16-example.com-a1b2c3.md   # note + frontmatter
assets/2026/12/2026-12-16-a1b2c3.png                 # downloaded images (<= 10MB)
```

Re-saving the same URL updates the original file in place: `created` is preserved and `updated` is recorded.

### Security notes

- The skill package contains no token; the script only ever sends it to `api.github.com`, never prints it
- Fine-grained PAT limited to a single repo, Contents read/write only
- If you use the config file, keep its permission at `600` and out of any git repo

### Requirements

Node >= 18 and network access to `api.github.com`.

---

## 中文

把网页和图片保存成 Markdown 书签——只需对你的 AI agent 说一声。

AgentKeep 是一个面向 AI agent（Trae、Claude Code、Cursor、云端 agent……）的 skill。你说"收藏这个"，agent 就会提取链接、写一段收藏理由，并把它以纯 Markdown 提交到**你自己的 GitHub 仓库**。一个 git 原生、agent 友好的"稍后读" / 第二大脑。

### 特性

- **零依赖** —— 单个 Node.js 脚本（`Node >= 18`，内置 fetch）
- 输出带 frontmatter 的 Markdown（title、url、tags、note、日期）
- 图片自动下载到 `assets/` 并嵌入笔记
- 幂等：重复收藏同一 URL（哪怕隔天或换了标题）都会原地更新原文件
- **不打包任何密钥** —— 每位使用者提供自己的仓库和 token

### 工作原理

1. agent 从你的消息或对话上下文中提取 URL（没有就直接问你）
2. agent 根据对话写 1–3 句收藏理由和标签
3. agent 运行 `scripts/save.mjs`，脚本下载图片并通过 GitHub Contents API 提交
4. 返回提交后的文件链接

### 配置（每位使用者一次性）

AgentKeep 本身不携带任何凭据，请自行提供 `BOOKMARK_REPO` 和 token：

| 运行环境 | 配置方式 |
|---|---|
| 支持环境变量 / secrets 注入的 agent 平台（推荐） | 在平台的 secrets 设置里配置 `BOOKMARK_REPO` 和 `BOOKMARK_TOKEN`，token 不会出现在对话里 |
| 本地终端 | 在 shell 配置（如 `~/.zshrc`）中 `export`，重开终端 |
| 无法设置环境变量的云端环境 | 写入 `~/.config/agentkeep/config.json`（可用 `BOOKMARK_CONFIG` 指定路径），权限设为 `600` |

解析优先级：环境变量优先（`BOOKMARK_TOKEN` > `GITHUB_TOKEN`），其次是配置文件。推荐用 `BOOKMARK_TOKEN` 而非 `GITHUB_TOKEN`，因为共享 / CI 环境常常自带同名 `GITHUB_TOKEN`。

创建 token：GitHub → Settings → Developer settings → Fine-grained tokens，**只授权一个仓库**（你的收藏仓库），权限仅 **Contents: Read and write**，建议设置较短有效期。`BOOKMARK_REPO` 格式为 `owner/repo`；仓库需至少有一个提交（如 README），完全空的仓库会返回 409。

### 用法

```bash
node scripts/save.mjs "https://example.com" \
  --note "收藏理由" --tags "设计,灵感" --title "标题"

# 长文本、多行备注通过 stdin 传入
printf '%s' "$NOTE" | node scripts/save.mjs "$URL" --note -

# 预览效果，不访问 GitHub
node scripts/save.mjs "https://example.com" --dry-run
```

实际使用时直接对 agent 说"收藏 https://..."即可。

### 命令行选项

| 参数 | 说明 |
|---|---|
| `--note "文本"` / `--note -` | 1–3 句收藏理由；`-` 表示从 stdin 读取 |
| `--tags "a,b"` | 2–5 个标签，逗号分隔 |
| `--title "标题"` | 可选；缺省使用域名 |
| `--type webpage\|image` | 缺省按 URL 扩展名自动判断 |
| `--dry-run` | 只打印目标文件和内容，不访问 GitHub |

### 仓库里会生成什么

```
content/bookmarks/2026-12-16-example.com-a1b2c3.md   # 笔记 + frontmatter
assets/2026/12/2026-12-16-a1b2c3.png                 # 下载的图片（<= 10MB）
```

重复收藏同一 URL 会原地更新原文件：保留首次的 created，并记录 updated。

### 安全说明

- skill 包不含任何 token；脚本只把它发送到 `api.github.com`，从不打印
- fine-grained PAT 限定单仓库、仅 Contents 读写
- 若使用配置文件，权限保持 `600`，且不要放进任何 git 仓库

### 环境要求

Node >= 18，可访问 `api.github.com`。
