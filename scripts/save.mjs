#!/usr/bin/env node
// agentkeep CLI — save webpages/images as Markdown bookmarks and commit them to a GitHub repo
// Requires: Node >= 18 (built-in fetch), zero third-party dependencies
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"]);
const CT_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/avif": "avif",
  "image/bmp": "bmp",
};
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const configPath = () => process.env.BOOKMARK_CONFIG || `${homedir()}/.config/agentkeep/config.json`;
const SETUP_HINT = `Missing configuration (this tool ships no secrets; each user provides their own). Pick one:
  1) Environment variables (locally: add to your shell profile; cloud agents: configure via the platform's env/secrets settings):
       BOOKMARK_REPO="owner/repo"
       BOOKMARK_TOKEN="your-token"    # GITHUB_TOKEN is also accepted, but shared environments may carry their own
       BOOKMARK_BRANCH="main"         # optional
  2) Config file (for environments without env var support), written to ${configPath()} (or set BOOKMARK_CONFIG to another path):
       {"repo":"owner/repo","token":"github_pat_...","branch":"main"}
     Recommended file permission: 600.
Token requirements: fine-grained PAT, granted Contents: Read and write on that repo only`;

const USAGE = `Usage:
  save.mjs <url> [--type webpage|image] [--note "note"| - ] [--tags "tag1,tag2"] [--title "title"] [--dry-run]

Options:
  --note -     read the note from stdin (for long or multi-line text)
  --dry-run    print the target file and content without touching GitHub
  --type       auto-detected from the URL extension when omitted (png/jpg/jpeg/gif/webp/svg/avif/bmp = image)

Config (env vars take precedence over the config file; use BOOKMARK_CONFIG to point at a config file):
  BOOKMARK_REPO=owner/repo (required)
  BOOKMARK_TOKEN=token (required; GITHUB_TOKEN is also accepted)
  BOOKMARK_BRANCH=main (optional, defaults to main)
  Config file defaults to ~/.config/agentkeep/config.json, format {"repo":"owner/repo","token":"...","branch":"main"}`;

function fail(msg) {
  console.error(`Error: ${msg}`);
  process.exit(1);
}

function parseArgs(argv) {
  const a = { _: [], note: "", tags: "", title: "", type: "", dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--dry-run") a.dryRun = true;
    else if (t === "-h" || t === "--help") a.help = true;
    else if (["--note", "--tags", "--title", "--type"].includes(t)) a[t.slice(2)] = argv[++i] ?? "";
    else if (t.startsWith("--note=")) a.note = t.slice(7);
    else if (t.startsWith("--tags=")) a.tags = t.slice(7);
    else if (t.startsWith("--title=")) a.title = t.slice(8);
    else if (t.startsWith("--type=")) a.type = t.slice(7);
    else a._.push(t);
  }
  return a;
}

async function readStdin() {
  if (process.stdin.isTTY) fail('--note - requires piped input, e.g. printf \'%s\' "note" | save.mjs <url> --note -');
  let s = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) s += chunk;
  return s.trim();
}

const pad = (n) => String(n).padStart(2, "0");
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const yamlStr = (s) => JSON.stringify(String(s));
const urlHash = (u) => createHash("sha1").update(u).digest("hex").slice(0, 6);

function slugify(s, fallback) {
  const slug = String(s ?? "")
    .trim()
    .replace(/[\\/:*?"<>|#^[\]]/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

function parseTags(s) {
  const out = [];
  for (const t of String(s ?? "").split(/[,，]/)) {
    const v = t.trim().replace(/[#[\]"]/g, "");
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 8);
}

function buildMarkdown({ title, url, type, tags, date, updated, note, imagePath }) {
  const fm = [
    "---",
    `title: ${yamlStr(title)}`,
    `url: ${yamlStr(url)}`,
    `type: ${yamlStr(type)}`,
    `tags: [${tags.map(yamlStr).join(", ")}]`,
    `created: ${date}`,
    updated ? `updated: ${updated}` : null,
    imagePath ? `image: ${yamlStr(imagePath)}` : null,
    "---",
  ]
    .filter(Boolean)
    .join("\n");
  let body = `\n${note || "(no note provided)"}\n`;
  if (type === "image" && imagePath) {
    body += `\n![${title}](../../${imagePath})\n`;
  }
  body += `\nSource: ${url}\n`;
  return fm + "\n" + body;
}

// Credential resolution: env vars first, then config file; never print the token in errors or logs
function loadConfig() {
  let fileCfg = {};
  try {
    const data = JSON.parse(readFileSync(configPath(), "utf8"));
    if (data && typeof data === "object") fileCfg = data;
  } catch {
    // Ignore a missing or invalid config file, rely on env vars only
  }
  return {
    repo: process.env.BOOKMARK_REPO || fileCfg.repo,
    token: process.env.BOOKMARK_TOKEN || process.env.GITHUB_TOKEN || fileCfg.token,
    branch: process.env.BOOKMARK_BRANCH || fileCfg.branch || "main",
  };
}

async function ghFetch(config, path, method, body) {
  const url = `https://api.github.com/repos/${config.repo}/contents/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}?ref=${encodeURIComponent(config.branch)}`;
  return fetch(url, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${config.token}`,
      "User-Agent": "agentkeep",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

// Write a single file; update via sha if it already exists. Pass knownSha to skip the lookup GET.
// Returns { url, updated }
async function putFile(config, path, contentB64, message, knownSha) {
  let sha = knownSha;
  if (sha === undefined) {
    const getRes = await ghFetch(config, path, "GET");
    if (!getRes.ok && getRes.status !== 404) {
      fail(`GitHub API error (GET ${path}, HTTP ${getRes.status})`);
    }
    sha = getRes.ok ? (await getRes.json()).sha : null;
  }

  const res = await ghFetch(config, path, "PUT", {
    message,
    content: contentB64,
    branch: config.branch,
    ...(sha ? { sha } : {}),
  });
  if (!res.ok) {
    const text = await res.text();
    const hint =
      res.status === 409
        ? "\nHint: if the repo is completely empty (no commits), initialize it on github.com first (e.g. add a README)."
        : "";
    fail(`GitHub commit failed (HTTP ${res.status}): ${text.slice(0, 300)}${hint}`);
  }
  const data = await res.json();
  return {
    url: data.content?.html_url ?? `https://github.com/${config.repo}/blob/${config.branch}/${path}`,
    updated: Boolean(sha),
  };
}

// Find the bookmark previously saved for this URL (its file name ends with -<hash>.md), so that
// re-saves update it in place instead of creating a second file (e.g. on a later day, or with a
// different title). Returns { path, sha, created, image } or null.
async function findExistingBookmark(config, hash) {
  const listRes = await ghFetch(config, "content/bookmarks", "GET");
  if (listRes.status === 404) return null; // no bookmarks yet
  if (!listRes.ok) fail(`GitHub API error (GET content/bookmarks, HTTP ${listRes.status})`);
  const entries = await listRes.json();
  if (!Array.isArray(entries)) return null;
  const hit = entries.find((e) => e.type === "file" && typeof e.name === "string" && e.name.endsWith(`-${hash}.md`));
  if (!hit) return null;

  const fileRes = await ghFetch(config, hit.path, "GET");
  if (!fileRes.ok) fail(`GitHub API error (GET ${hit.path}, HTTP ${fileRes.status})`);
  const data = await fileRes.json();
  const text = Buffer.from(String(data.content ?? "").replace(/\s/g, ""), "base64").toString("utf8");
  return {
    path: hit.path,
    sha: data.sha,
    created: text.match(/^created:\s*(\d{4}-\d{2}-\d{2})\s*$/m)?.[1] ?? null,
    image: text.match(/^image:\s*"([^"]+)"\s*$/m)?.[1] ?? null,
  };
}

async function fetchImage(urlObj, urlExt) {
  const res = await fetch(urlObj.href, {
    headers: { "User-Agent": "Mozilla/5.0 (agentkeep)", Accept: "image/*,*/*" },
    redirect: "follow",
  });
  if (!res.ok) fail(`Image download failed (HTTP ${res.status}): ${urlObj.href}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) fail(`Image is empty: ${urlObj.href}`);
  if (buf.length > MAX_IMAGE_BYTES) {
    fail(`Image exceeds 10MB (${(buf.length / 1048576).toFixed(1)}MB); consider bookmarking the link only`);
  }
  const ct = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  return { buf, ext: CT_EXT[ct] || urlExt || "png" };
}

async function main() {
  const [major] = process.versions.node.split(".").map(Number);
  if (major < 18) fail(`Node >= 18 required, current version is ${process.versions.node}`);

  const args = parseArgs(process.argv.slice(2));
  if (args.help || args._.length === 0) {
    console.log(USAGE);
    process.exit(args.help ? 0 : 1);
  }

  const rawUrl = args._[0];
  let urlObj;
  try {
    urlObj = new URL(rawUrl);
  } catch {
    fail(`Invalid URL: ${rawUrl}`);
  }
  if (urlObj.protocol !== "http:" && urlObj.protocol !== "https:") fail("Only http/https URLs are supported");

  const urlExt = (urlObj.pathname.match(/\.([a-zA-Z0-9]+)$/)?.[1] || "").toLowerCase();
  const type = args.type || (IMAGE_EXTS.has(urlExt) ? "image" : "webpage");
  if (type !== "webpage" && type !== "image") fail("--type must be webpage or image");

  const note = args.note === "-" ? await readStdin() : (args.note || "").trim();
  const tags = parseTags(args.tags);
  const date = localDate();

  const config = loadConfig();
  if (!args.dryRun && (!config.repo || !config.token)) fail(SETUP_HINT);

  let imageInfo = null;
  if (type === "image" && !args.dryRun) {
    imageInfo = await fetchImage(urlObj, urlExt);
  }

  const hash = urlHash(urlObj.href);
  const hostname = urlObj.hostname.replace(/^www\./, "");
  const title = (args.title || "").trim() || (type === "image" ? `${hostname} image bookmark` : hostname);
  const slug = slugify(args.title, hostname);

  // Look up an existing bookmark for this URL; re-saves then update it in place,
  // keeping the original file name, created date, and image path.
  const existing = args.dryRun ? null : await findExistingBookmark(config, hash);
  const mdPath = existing?.path ?? `content/bookmarks/${date}-${slug}-${hash}.md`;
  const imagePath =
    type === "image"
      ? (existing?.image ??
        `assets/${date.slice(0, 4)}/${date.slice(5, 7)}/${date}-${hash}.${imageInfo?.ext || urlExt || "png"}`)
      : null;
  const created = existing?.created ?? date;
  const updated = existing ? date : null;

  const markdown = buildMarkdown({ title, url: urlObj.href, type, tags, date: created, updated, note, imagePath });

  if (args.dryRun) {
    console.log(`[dry-run] Target repo: ${config.repo || "(BOOKMARK_REPO not configured)"}@${config.branch}`);
    console.log(`[dry-run] Will write: ${mdPath}`);
    if (imagePath) console.log(`[dry-run] Image will be saved to: ${imagePath}`);
    console.log(`[dry-run] Markdown content below (re-saving the same URL updates this file):\n`);
    console.log(markdown);
    return;
  }

  if (imagePath) {
    await putFile(config, imagePath, imageInfo.buf.toString("base64"), `bookmark: image ${hash}`);
  }
  const result = await putFile(
    config,
    mdPath,
    Buffer.from(markdown, "utf8").toString("base64"),
    `bookmark: save ${title}`,
    existing?.sha
  );

  console.log(`Saved (${result.updated ? "updated" : "new"})`);
  console.log(`  Content: ${urlObj.href}`);
  console.log(`  File: ${mdPath}`);
  if (imagePath) console.log(`  Image: ${imagePath}`);
  console.log(`  View: ${result.url}`);
}

main();
