# Mappings folder (example)

Skeleton of a folder that centralizes Mapping projects and comes ready for any AI agent that speaks MCP: the server, the roots, the `spec-author`, `watch-conversations` and `screen-builder` skills and the explanation for the agent (`AGENTS.md`) live inside the folder, by relative path. Each tool only gets a small configuration file pointing to the same command.

## How to use

1. Copy this folder wherever you like (e.g. `~/mappings`) and start a Git repository in it.
2. Run `./setup.sh` (needs Node ≥ 20 and `curl`). It downloads from the latest Mapping `mcp-v*` release the server (`tools/mapping-mcp.js`), the `spec-author`, `watch-conversations` and `screen-builder` skills, the `AGENTS.md` rules, `watch-comments.mjs` (the conversation watcher, in the root) and the signature extractor (`tools/mapping-signature.mjs`), checks the `sha256` of all of them and only then updates the folder. For a specific version: `./setup.sh mcp-v0.5.0`; to test a release candidate or a PR build: `./setup.sh mcp-v0.5.0-rc.1` or `./setup.sh mcp-snapshot-pr172`.
3. Fill in the "What these mappings are for" section of `AGENTS.md`: it is what the agent cannot discover on its own.
4. Open the folder in the agent and approve the `mapping` server. Open the projects in the Mapping app as a **folder**, inside `projects/`.
5. Version `tools/mapping-mcp.js` and its `.sha256` together: whoever clones has the server working without installing anything.

## Updating

Run `./setup.sh` again (or `./setup.sh <tag>`). Each run, in this order:

1. Downloads everything from the release (`mapping-mcp.js`, `mapping-signature.mjs`, `setup.sh`, `SKILL.md`, `AGENTS.mapping.md`, `watch-comments.mjs`, `watch-conversations.SKILL.md` and `screen-builder.SKILL.md`, each with its `.sha256`) to a temporary folder and **checks the `sha256` of all of them before replacing any file**. If one does not match, the script stops with an error and nothing in the folder changes.
2. **Updates itself.** If the release's `setup.sh` differs from the local one, it replaces the file at once, warns "setup.sh updated" and runs again, once only. `./setup.sh --no-self-update` (or `./setup.sh <tag> --no-self-update`) turns that off and carries on with the script you have. A release without `setup.sh` (an old tag): carries on with the current one and warns.
3. Replaces the server in `tools/`.
4. Brings the `spec-author` skill **from the same release as the server** to `.agents/skills/spec-author/SKILL.md` (if the release does not have it, it uses the one from `main` and warns). In `.claude/skills/spec-author`: if it is already a link, nothing; if it is a folder (a copy), copies again; if it does not exist, creates the link (and a copy where links do not exist).
5. Installs the `watch-conversations` skill (release file `watch-conversations.SKILL.md`) in `.agents/skills/watch-conversations/SKILL.md`, with the same rules as `spec-author` in `.claude/skills/watch-conversations` (a link stays a link, a copy is copied again, absent: link, or a copy where links do not exist). A release without it (an old tag): warns and whatever is there stays.
6. Installs the `screen-builder` skill (release file `screen-builder.SKILL.md`) in `.agents/skills/screen-builder/SKILL.md`, with the same rules as `spec-author` in `.claude/skills/screen-builder`. A release without it (an old tag): warns and whatever is there stays.
7. Installs `watch-comments.mjs` in the workspace root, over whatever is there, with no backup (it is a managed file, like the server; do not edit it). A release without it (an old tag): warns and the local file, if any, stays.
8. Installs the extractor `tools/mapping-signature.mjs` (and its `.sha256`) next to the server, also with no backup; a release without it: warns and the local one stays. Usage: `node tools/mapping-signature.mjs kotlin --file … --symbol … [--path] [--ref] [--also] [--overload] [--out]`; it extracts the signature sheet that the agent passes to `plan_signature_import`.
9. **Official libraries** (only with the flags below, or when `tools/libraries.json` already lists some): asks the server it just installed to copy `kotlin` and `material3-compose` into `specializations/<id>/` (`especializacoes/<id>/` in a workspace that still has that folder) and records each one's version and file hashes in `tools/libraries.json`. A later run, with or without the flag, updates the registered libraries whose files are still as installed and **never overwrites a copy you changed**: it warns with the changed files and leaves it alone. The outcome of each library goes in the summary: `installed`, `updated`, `no-change`, `kept-modified` (you changed it), `kept-newer` (yours is newer than the server's) or `replaced`.
10. Updates the rules block of `AGENTS.md`, described below.
11. Prints a summary: the server version, where the `spec-author` skill came from, what happened to `AGENTS.md`, the `Watch skill:` and `Screen skill:` lines (`installed`, `updated`, `no change` or `not updated (release without the skill)`), `Watcher:` and `Extractor:` lines (`installed`, `updated`, `no change` or `not updated (release without the …)`) and the `Libraries:` line (`none`, or `<id> <outcome> (v<version>)` for each library). Running twice in a row changes nothing the second time (and creates no backup).

### Official libraries: `--libraries` and `--libraries-replace`

```bash
./setup.sh --libraries all                      # kotlin and material3-compose
./setup.sh --libraries kotlin                   # one of them (comma-separated for several)
./setup.sh --libraries-replace kotlin           # replace the copy you changed; repeatable
./setup.sh mcp-v0.100.0 --libraries all         # with a tag, in any order
```

- `--libraries <ids|all>` installs the libraries into `specializations/<id>/` from the server the run just checked, so their version is always the server's. Only `kotlin` and `material3-compose` install; the other references (the examples and `notes`) are read through the MCP (`list_reference_libraries`, `get_reference_file`) and install nothing. An id the server refuses is reported, the rest is installed, and the script exits 1 at the end.
- `--libraries-replace <id>` replaces a library you changed with the server's copy and keeps yours in `.mapping-backup/<id>-<YYYYMMDD-HHMMSS>/` (the folder is in the `.gitignore`). It implies installing that id.
- Without a flag, `setup.sh` still updates the libraries registered in `tools/libraries.json`; with none registered, it installs nothing and prints `Libraries: none`.
- Installing is not applying: to use a library in a project, apply the folder in the app (Specializations › Apply folder…) or ask the agent for a proposal. An installed library already applied to a project updates the usual way (`plan_library_update`).
- Any other `--option` exits 2 before anything is downloaded.
- A workspace with an old `setup.sh` would read `--libraries` as a tag: run `./setup.sh` once **without** the flag (it updates itself), then run it with the flag.

### Workspace created before this

Whoever already has an old `setup.sh` runs this line **once**, in the workspace folder; after that `./setup.sh` updates itself:

```bash
curl -fsSL https://github.com/fabianofranca/mapping/releases/latest/download/setup.sh -o setup.sh && chmod +x setup.sh && ./setup.sh
```

It only works after the first stable release that ships `setup.sh`; before that, use the release candidate: replace `latest/download` with `download/<tag>` and pass the same tag to `./setup.sh` (e.g. `…/releases/download/mcp-v0.25.0-rc.1/setup.sh -o setup.sh && chmod +x setup.sh && ./setup.sh mcp-v0.25.0-rc.1`).

A workspace created before the `scratch/` folder (MCP 0.51) adds it by hand, once: `"--scratch", "scratch"` after the two `--root` in the client configuration (`.mcp.json`, `.cursor/mcp.json`, `.gemini/settings.json`, `.vscode/mcp.json`; `--scratch scratch` after the roots in the `args` of `.codex/config.toml`) and a `scratch/` line in the `.gitignore`. `setup.sh` never touches those files. Without it, `list_projects` returns `scratch: []` and the `operationsFile` keeps working inside the roots.

### `AGENTS.md` and the markers

The rules for the agent live in a **managed block**, between the lines `<!-- mapping:begin … -->` and `<!-- mapping:end -->`. `setup.sh` replaces only what is between them; **do not edit the block**, because the next update overwrites it. Everything outside the block is yours, starting with the "What these mappings are for" section.

- No `AGENTS.md`: creates one (title, an empty "What these mappings are for" section and the block).
- With the markers: replaces only the block.
- No markers and with the `AGENTS.md` of the old skeleton: keeps a backup `AGENTS.md.bak-YYYYMMDD-HHMMSS`, preserves the "Para que servem" section as it is and puts the block in place of the other sections.
- No markers and with an `AGENTS.md` the script does not recognize: keeps the backup, appends the block at the end and warns "review AGENTS.md: the old Mapping sections may have ended up duplicated".
- Broken markers (one without the other, out of order or repeated): does not touch the file and warns.

### What `setup.sh` touches and what it does not

Touches: `tools/mapping-mcp.js` and `tools/mapping-signature.mjs` (and the `.sha256` files), `tools/libraries.json` and, only with `--libraries` or an earlier registration, `specializations/<id>/` of the official libraries (`.mapping-backup/` with `--libraries-replace`), `.agents/skills/spec-author/`, `.claude/skills/spec-author`, `.agents/skills/watch-conversations/`, `.claude/skills/watch-conversations`, `.agents/skills/screen-builder/`, `.claude/skills/screen-builder`, `watch-comments.mjs` (in the root) and the `AGENTS.md` block (with the backup when the structure changes); inside a git work tree it also touches the `.gitattributes` at the workspace root (it appends the line `mapping.json merge=mapping` once and never rewrites another line) and the repository's local git config (`merge.mapping.name` and `merge.mapping.driver`). **Never touches:** `projects/`, the rest of `specializations/` (a library you changed stays as it is), an existing `CLAUDE.md`, `.mcp.json` and the configurations of the other clients (you may have other servers registered in them).

### Security

The `sha256` comes from the same release as the files it checks: it protects against a corrupted or incomplete file, **not against a tampered release**. It is the same trust `mapping-mcp.js` already required: whoever publishes the Mapping release can change what your `setup.sh` downloads and runs. The script never runs anything that has not passed the check. Whoever prefers to pin the version of `setup.sh` itself uses `--no-self-update`.

### If GitHub does not respond

`setup.sh` shows the reason for each download failure, with the HTTP code, and retries twice when the failure may be temporary. If the direct download of the release answers 5xx, 429 or does not answer, it still tries the GitHub assets API (only `curl` and `node`, no `gh` and no token) and warns: `direct download failed (HTTP 504); using the GitHub assets API`. The `sha256` of all the files is checked the same way, and nothing changes if something fails. What each message means:

- `release … does not include <file> (HTTP 404)`: the release (or the tag you passed) does not publish the file; check the tag in [Releases](https://github.com/fabianofranca/mapping/releases);
- `GitHub did not respond (HTTP 5xx)`: GitHub is down; wait a few minutes and run again;
- `no response from <host> … Check the network`: DNS, connection or proxy; the `curl` text comes along;
- `HTTP <other code>`: the script does not interpret it (e.g. 401 and 403); the URL is in the message.

Last resort, if not even the API responds: download the release with `gh release download mcp-vX.Y.Z` into a folder and run `MAPPING_RELEASE_BASE=file://<folder> ./setup.sh mcp-vX.Y.Z`. Whoever still has an **old** `setup.sh` keeps hitting the failure until **one** download succeeds: the fix only arrives when the new script arrives through self-update (or through the line in "Workspace created before this"); for that, use the last resort above.

### Variables for testing only

`MAPPING_RELEASE_BASE` replaces the origin of the release (in place of `https://github.com/fabianofranca/mapping/releases/…`) and `MAPPING_RAW_BASE`, that of `main` (where the skill comes from if the release does not have it); both accept `file://` (with `MAPPING_RELEASE_BASE` set, the second path through the assets API is turned off). `MAPPING_GITHUB_BASE` replaces `https://github.com` (the direct download) and `MAPPING_GITHUB_API`, `https://api.github.com` (the second path), to point the script at a local server. They exist for the tests and for Mapping's tester, **do not use them day to day**: pointed at a place you do not control, they decide what the script downloads and runs. `MAPPING_SETUP_UPDATED` is internal (it marks the second round of self-update).

### Windows without WSL

`setup.sh` needs a POSIX shell. On Windows without WSL, do the steps by hand, with the files of the same release:

1. Download `mapping-mcp.js` and `mapping-mcp.js.sha256` into `tools/`, and check the `sha256` (`certutil -hashfile tools\mapping-mcp.js SHA256`).
2. Download `SKILL.md` into `.agents/skills/spec-author/` and copy that folder to `.claude/skills/spec-author/`.
3. Download `AGENTS.mapping.md` and paste its content (the lines from `<!-- mapping:begin … -->` to `<!-- mapping:end -->`) into your `AGENTS.md`, in place of the block that is already there (or at the end of the file, if it is the first).
4. Download `watch-conversations.SKILL.md` into `.agents/skills/watch-conversations/` and rename it to `SKILL.md`, then copy that folder to `.claude/skills/watch-conversations/`; check the `sha256` against `watch-conversations.SKILL.md.sha256` (`certutil -hashfile watch-conversations.SKILL.md SHA256`).
5. Download `screen-builder.SKILL.md` into `.agents/skills/screen-builder/` and rename it to `SKILL.md`, then copy that folder to `.claude/skills/screen-builder/`; check the `sha256` against `screen-builder.SKILL.md.sha256` (`certutil -hashfile screen-builder.SKILL.md SHA256`).
6. Download `watch-comments.mjs` and `watch-comments.mjs.sha256` into the workspace root and check the `sha256` (`certutil -hashfile watch-comments.mjs SHA256`).
7. Download `mapping-signature.mjs` and `mapping-signature.mjs.sha256` into `tools/` and check the `sha256`.
8. The release's `setup.sh` is not needed; download it only if you will run it later in WSL.

## Conversations: waking the agent (`watch-comments.mjs`)

Anchored conversations live in `projects/<project>/comments/` (format in Mapping's `docs/COMMENT-FORMAT.md`). The MCP server **never triggers an agent**: it only reads and writes conversations when the agent is already up. For the agent to wake up on its own when someone asks something, leave `watch-comments.mjs` (in the workspace root; `setup.sh` installs and updates it) running (Node ≥ 20, no dependencies). **Never edit `watch-comments.mjs`**: `setup.sh` undoes the edit on the next update; use its options. There are two modes.

### Mode 1: a new agent per wake

Pass the command that opens your agent after the `--`, in a terminal:

```bash
node watch-comments.mjs -- claude -p "There are conversations awaiting you in projects/. Follow the Conversations section of AGENTS.md."
```

The command receives `MAPPING_AWAITING`, a JSON with `[{ "project", "thread", "path" }]` of the conversations that triggered the run. Each wake starts an agent without the context of the chat you are in.

### Mode 2: the same chat, with the `watch-conversations` skill

With `--emit` the watcher runs no command: it prints **one** `MAPPING_WAKE <json>` line (the same JSON) per batch to stdout, and the logs stay on stderr. A background process of the client turns that line into a wake of the **current chat** (Claude Code's `Monitor`; Cursor's shell tool with `notify_on_output`). Nothing is spent while waiting.

You do not have to type the command: open the agent in the workspace and say **"watch the conversations"**. The `watch-conversations` skill (`.agents/skills/watch-conversations/SKILL.md`, installed by `setup.sh` like `spec-author`) checks the preparation, answers what is already waiting, starts the watcher with the projects root of the client configuration, answers each wake and, on "stop watching the conversations", stops it. The command it runs is:

```bash
node watch-comments.mjs --emit --state .mapping-watch/state.json --quiet 1 --root <root>
```

- `--state <file>` keeps the handled conversation and message pairs between runs (temporary file + rename), so restarting the watcher does not repeat wakes, and a pair that arrived while it was stopped fires on the restart. A missing or invalid file starts empty.
- `.mapping-watch/` (the state folder) is in this example's `.gitignore`. **Existing workspaces:** `setup.sh` never touches `.gitignore`; add the line `.mapping-watch/` yourself.
- **Limits:** the client and the chat must stay open (Claude Code cloud sessions do not work: the container stops when idle). A long chat costs more with each answer: open a new chat and run the skill again. The latency is about 1 s from the watcher plus the time the agent takes to write. For a client without output notifications, the agent can loop on `wait_for_comment` (plan B, in the agent guide; it spends tokens on every round).

### What both modes do

- Watches `projects/*/comments/` and waits **5 s with no change** (`--quiet <seconds>` adjusts it) before acting.
- Only wakes the agent if there is an **open** conversation whose last message is from a person (it awaits the agent). A resolved conversation, or one that awaits a person, triggers nothing.
- Each conversation and last-message pair is handled once, so a conversation the agent left unanswered does not become a loop. In the command mode it runs **one command at a time**: a change during the run waits for it to finish and is reevaluated.
- `--root <folder>` changes the watched folder (default: `projects/` next to the script, or `projetos/` if that is the only one). The start log names the root and how many project folders it found. Ctrl+C stops it.

## Merging branches

Inside a git repository, `setup.sh` registers the Mapping **merge driver** for `mapping.json` (the `.gitattributes` line and the local git config; the summary line says `Merge driver: installed`, `no change` or `skipped (not a git repository)`). When two branches changed the same project, `git merge` and `git rebase` then run `tools/mapping-mcp.js --merge-driver` instead of joining the file as text:

- **What it does.** It merges by entity and field what does not conflict, so `mapping.json` stays valid, with no conflict markers. What really conflicts (the same field changed to different values, something one side removed and the other changed) stays as in your branch and goes to a **merge proposal** in `proposals/merge-<id>/`, and git marks the file as conflicted.
- **What you do.** Open the project in the app, review the merge proposal, which speaks of **ours** and **theirs** (**Take theirs** gives the other branch's value, **Keep ours** gives yours; in a `git rebase`, "ours" is the branch you are rebasing onto and "theirs" is your replayed commit) and apply it. The proposal level lists what stayed as ours with no review (**Kept as ours**), and a library change says how many markings use it. When both branches replaced a screen image or updated a library and theirs has a commit, that is a change you take or keep too, and the other side's files already wait in the proposal folder: you do not copy them. When you finish, run `git add .` in the project folder (the merged `mapping.json`, the proposal, the copied images and library files) and commit. An agent does not review it for you: it only runs the `git add` and the commit after you finish. An agent does not review it for you: it only runs the `git add` and the commit after you finish.
- **Without conflicts** it writes no proposal and the merge goes on as any other.
- **The GitHub website does not run the driver:** a merge or a conflict resolved there falls back to git's text merge, as before. Merge locally to get the driver.
- **Does not apply** to a clone where `setup.sh` has not run: the git config lives in each clone's `.git/config`, so run `./setup.sh` once after cloning. The `.gitattributes` line travels with the repository.

## Renaming the folders

Workspaces created before the English names have `projetos/` and `especializacoes/`. They keep working: `setup.sh` never moves or renames anything, and the watcher and the skills read the root from the client configuration. `setup.sh` only warns once: it creates no `projects/` or `specializations/` next to an old folder. To rename, by hand:

1. Close the agent and the Mapping app on the workspace.
2. `mv projetos projects` and `mv especializacoes specializations` (each folder on its own; only the ones you have).
3. In each client configuration (`.mcp.json`, `.cursor/mcp.json`, `.gemini/settings.json`, `.vscode/mcp.json`, `.codex/config.toml`), change `--root projetos` to `--root projects` and `--root especializacoes` to `--root specializations`.
4. In `.gitignore`, change `projetos/**/backups/` to `projects/**/backups/`.
5. Open the agent again and run `list_projects`: the roots must show the new paths. Reopen the projects in the app from `projects/`.

## Where each tool reads its configuration

All of them point to the same command: `node tools/mapping-mcp.js --root projects --root specializations`. The names change between versions; if a tool does not find the server, check its docs and adjust only the corresponding file.

| Tool              | MCP server              | Instructions                      | Skill                    |
| ----------------- | ----------------------- | --------------------------------- | ------------------------ |
| Claude Code       | `.mcp.json`             | `CLAUDE.md` (imports `AGENTS.md`) | `.claude/skills/` (link) |
| Cursor            | `.cursor/mcp.json`      | `AGENTS.md`                       | `.agents/skills/`        |
| Gemini CLI        | `.gemini/settings.json` | `AGENTS.md`                       | `.agents/skills/`        |
| Copilot (VS Code) | `.vscode/mcp.json`      | `AGENTS.md`                       | `.agents/skills/`        |
| Codex CLI         | `.codex/config.toml`    | `AGENTS.md`                       | `.agents/skills/`        |

## Two roots, not the whole folder

`projects/` is where the server looks for `mapping.json` (at any depth). `specializations/` holds the sources of the specializations, which must be inside a root for `validate_specialization({ path })` and `apply_specialization` to read them. `.git/` and `tools/` stay out.

`shared/` is **not** a root: it holds the team's profiles (`people/`) and a project that uses it declares it in its `shared.json`. The server reads it, read only, when a project declares it (`list_people`, and the authors' name and role in the conversations): only `mapping-shared.json` and `people/*.json`, and only because the folder is inside the directory where the client was opened. It never writes it.

`scratch/` is a third folder, **read-only** for the server: put there the temporary batches (`operationsFile`) and the images a batch reads (exported screens). The server never writes in it and never looks for projects or specializations in it (a `mapping.json` copied there is not a project, and a library package must be inside a root). It is ignored by git: delete what you no longer need. Create the folder when you write the first file.

## Writing the solution from the markings

Each type's `code` says how to create an instance of it on each platform; the file that defines it lives in the specialization's repository (`repo`). The check that code files exist is confined to the directory where the client was opened. For that work (`get_code_hints`, `find_by_code`), open the agent in the code repository and register the server there with this folder as the root by absolute path:

```json
{
  "mcpServers": {
    "mapping": {
      "command": "node",
      "args": ["/path/mappings/tools/mapping-mcp.js", "--root", "/path/mappings/projects"]
    }
  }
}
```

To map, review proposals and write specializations, open the agent in this folder.

## Reference

Server and tools: Mapping's `docs/MCP.md` and `docs/AGENT-GUIDE.md`. Specialization format: `docs/SPEC-FORMAT.md`. Skill: `.agents/skills/spec-author/SKILL.md` in the Mapping repository (the source of the `SKILL.md` that each release publishes and `setup.sh` brings).
