---
name: agentkeep
description: Save webpages or images as Markdown bookmarks to a GitHub repo via scripts/save.mjs. Use when the user says bookmark/save/keep this link or image (also 收藏/帮我收藏 in Chinese). Do not use for local files or notes.
---

# AgentKeep

Save webpages or images the user wants to keep into a GitHub bookmark repo (the repo pointed to by the user's own BOOKMARK_REPO env var or config file).

## Steps

1. Determine the target URL, by priority:
   - a link given in the user's message
   - a link/image currently being discussed in the conversation or in files the user has open
   - if neither, ask the user for the link — do not guess
2. Determine the type: treat it as image if the URL ends with png/jpg/jpeg/gif/webp/svg/avif/bmp, or the user explicitly says it is an image; otherwise webpage.
3. Generate content:
   - note: 1-3 sentences explaining what this is and why the user keeps it (extracted from the conversation; never invent)
   - tags: 2-5 keywords inferred from the content, comma separated
   - title: provide when the content has a clear title, otherwise omit
4. Run the command (the script lives at scripts/save.mjs inside this skill's directory; replace `<skill-dir>` with the skill's actual load path):
   ```bash
   node <skill-dir>/scripts/save.mjs "https://example.com" --note "one-line reason" --tags "design,inspiration" --title "Title"
   ```
   - For long, multi-line, or special-character notes, pass them via stdin instead:
     ```bash
     printf '%s' "$NOTE" | node <skill-dir>/scripts/save.mjs "$URL" --note -
     ```
   - Bookmarking an image: just pass the image URL; the script downloads it into the repo's assets/ directory
   - Add `--dry-run` when the user wants a preview (no GitHub access)
5. When the script reports missing configuration (this skill ships no secrets; every user provides their own), guide the user through one-time setup based on the environment:
   - agent platform supports env/secrets injection: have the user configure BOOKMARK_REPO and BOOKMARK_TOKEN in the platform settings; do not ask the user to paste the token into the chat
   - local terminal: have the user export them in their shell config (e.g. ~/.zshrc) and reopen the terminal
   - cloud environment without env var support: write the config to ~/.config/agentkeep/config.json for the user (format shown in the script's error message; recommended permission 600); do not repeat the token in your reply
   - the token must be a fine-grained PAT granted Contents: Read and write on the target repo only. Never fabricate, record, or commit a token on the user's behalf
6. On success, briefly confirm the result (saved file name and link); do not dump the full log.

## Constraints

- Re-saving the same URL updates the existing file (matched by URL hash — even on a later day or with a different title) — expected behavior, no dedup check needed.
- Do not perform any other write operations on that repo beyond the bookmark itself.
- If the user asks to bookmark something but no link exists in the message or context, ask first.
- Never bundle tokens or personal repo settings when distributing this skill; credential resolution order is BOOKMARK_TOKEN > GITHUB_TOKEN > config file.

## Muse: API route, no per-write confirmation

- In Muse, prefer the GitHub Contents API with a fine-grained token (bookmark repo only, Contents: Read and write) stored through Muse's secure API-access flow, over the GitHub connector write. The connector asks for a confirmation tap on every write; the API route does not.
- The same token can cover several of the user's own repos (e.g. a bookmarks repo and a posts repo) if the user selects them all when creating it; each repo still gets only Contents access.
- Keep the token in secure storage only. Never ask the user to paste it into chat, and never write it into the skill, memory, or a plain config file in Muse.
- Fall back to the connector route only if the API call returns 401/403 (token expired or repo removed from its scope), and tell the user plainly.
- Verified 2026-12-17 in Muse: bookmark re-save via Contents API returned 200 with no confirmation card.
