# Mappings

## What these mappings are for

These mappings are used to **design and evolve Mapping itself**: map the application's screens, flows and components in order to create new features and improve the product's UI/UX.

The outcome of each piece of work is its **implementation**: from the markings and annotations, open **new issues in the Mapping repository**, each with its scope, the expected behavior and the mapping item that originated it (a `mapping://…` reference), so that every issue can be implemented without depending on this workspace.

**Language:** work on files, issues and commits in English. The content of mapping projects (annotations, conversations) may be written in the language the author prefers.

<!-- mapping:begin (gerenciado pelo setup.sh; não edite entre estas linhas) -->

This folder centralizes the **Mapping** projects: containers (images of screens, prototypes, diagrams, or areas with no file) with marked rectangular areas, organized into layers and described by annotations, each project in a folder with a `mapping.json`. It is tool-agnostic: everything you need is here, by relative path.

## Structure

| Folder                   | What it is                                                                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projects/<name>/`       | A Mapping project: `mapping.json`, `images/`, `specs/` (copies of the applied specializations), `proposals/`.                                            |
| `specializations/`       | The **sources** of the specializations (`<id>.json`). The copy in `projects/*/specs/` is derived; edit here and reapply.                                 |
| `shared/`                | Only when the team uses a shared folder: its `people/` and `mapping-shared.json`, outside the roots. Read only for you: `list_people` lists the team of a project; never edit it. |
| `tools/mapping-mcp.js`   | The Mapping MCP server (self-contained; Node ≥ 20).                                                                                                      |
| `tools/libraries.json`   | The record `setup.sh --libraries` keeps of the official libraries installed in `specializations/<id>/` (version and the hash of each file). Managed: do not edit. |
| `.agents/skills/`        | Skills in the Agent Skills standard (`spec-author`, `watch-conversations` and `screen-builder`); `.claude/skills/<name>` is a link to each folder (or a copy, where links do not exist; `setup.sh` recopies it). |
| `.mcp.json` and siblings | The same server configuration for each client (Claude Code, Cursor, Gemini CLI, Copilot, Codex).                                                         |

## MCP server `mapping`

The tools appear as `mcp__mapping__…` (or `mapping/…`, depending on the client). If they do not appear, the client did not load this folder's configuration; the command is:

```
node tools/mapping-mcp.js --root projects --root specializations --scratch scratch
```

Start with `list_projects`. Read the resource `mapping-docs://MODEL.md` first: the whole model on one page, with where each detail is. The server describes its usage in its own instructions and in the `mapping-docs://AGENT-GUIDE.md` guide, which is large: read it by section with `read_doc` (`read_doc({ doc: "AGENT-GUIDE.md" })` lists the headings; "The tools at a glance" says what each tool gives), after the model page, before the first change. Items are cited by reference `mapping://<project>/<m|i|a|p>/<code>`, URL only (no readable path and with the project encoded: `My%20Project`); a reference in the old format gives `invalid-ref` and must be copied again from the app.

**Scratch folder.** Temporary batches (`operationsFile`) and exported images go in `scratch/`, never in `projects/` or `specializations/`; the server only reads it; delete what you no longer need. If `list_projects` returns `scratch: []`, ask the person to add `--scratch scratch` to the client configuration and `scratch/` to the `.gitignore`.

## Rules

- **Never edit `mapping.json`, `specs/` or `proposals/` by hand.** Every change goes through `plan_changes` (preview) and `propose_changes` (saves a proposal); the person reviews and applies it in the app. After proposing, notify them and wait for the review (`get_proposal`, `get_proposal_review`).
- **A merge proposal is the person's.** A proposal with `merge` in `get_proposal` comes from `git merge` (the merge driver) and holds the conflicts of two branches: never revise or supersede it (`revise_proposal` and `propose_changes` with `supersedes` answer `merge-proposal`). The person reviews it in the app (ours and theirs, **Take theirs** or **Keep ours** per change); after the review, `git add` the project folder (the merged `mapping.json`, the proposal and the files the merge copied) and commit.
- **Perspectives.** `get_project` returns `perspectives` and `arrivals`, `get_perspective` the roots of a perspective (it also previews a batch or a proposal), and `get_marking` and `get_container` say in which perspectives the item appears. You may create, rename, delete and fill the "For everyone" perspectives in a batch (`add_perspective`, `rename_perspective`, `delete_perspective`, `send_to_perspective`, `remove_from_perspective`, `move_in_perspective`), always as a proposal; a marking or container you create enters no perspective unless the batch sends it, and the "Only me" ones are not yours (details in the "Perspectives" item of the concepts of the `mapping-docs://AGENT-GUIDE.md` guide, read with `read_doc`).
- **Specializations start in `specializations/`**, with the `spec-author` skill (below), are validated with `validate_specialization` and applied to a project only by proposal (`apply_specialization` inside `propose_changes`). To change an applied one, edit the source, bump the `version` and send `update_specialization`. **Libraries** (`formatVersion` 4) are **folders** `specializations/<id>/`: validate with `validate_library({ path })` (not just the file) and hand the validated folder to the person, who applies it in the app (Specializations) or asks you to propose it: `apply_specialization` (or `update_specialization`, for a major version) in a `propose_changes`, with `file` = the folder (before that, on an update, `plan_library_update` shows the impact); details in "Writing a library" in the `mapping-docs://AGENT-GUIDE.md` guide (`read_doc`). To read the components, use `list_components` and `get_component`. **Reference libraries** (`list_reference_libraries`, `get_reference_file` and the `reference` selector of `list_components`, `get_component` and `get_library_document`) are examples to copy the style from, read-only; an official library installed in `specializations/<id>/` (`kotlin`, `material3-compose`) is updated by `setup.sh` only while nobody edits it.
- **Coordinates** of a marking are in pixels of the container's original image (the letter `i` in `mapping://…/i/…` references is the container). The exception is the **canvas marking** (`space: "canvas"`, `container: null`), which wraps containers and has a `rect` in canvas units, with no image to crop (`get_marking_image` answers `canvas-marking`). Who is inside whom comes **ready**: `parent` and `members` in `get_marking`, `parent` in `get_container`; read it, do not compute intersections and do not choose the parent (`parent` in `create_marking`/`update_marking` is ignored with a warning).
- **Notes, tables and arrows.** A `floating` type (the notes library: `note`, which also holds the table: its `rows` field) creates a **floating** marking, on the canvas, that belongs to nothing; it is linked to the element by an **arrow**, which is a marking that points (`create_arrow`, `from`/`to`; never `points`). To find a button's note or table, read `arrows` in the button's `get_marking` and follow the floating end. To create one, use `create_marking` with `near` the button and `create_arrow`, in a single batch. Types with `appliesTo: ["arrow"]` annotate the arrow. To create a marking around others (the app's **Wrap**), use `wrap_items` with the items, without computing the rectangle by hand. If an item fills the container, the new one gets the same rectangle as it and is the item's **parent**, in the plan and in the applied project (read the response's `membership`). It also holds with `move_marking` in the batch; the rare exception is the known limit #625 (a new tie between markings that already existed, decided by an intermediate step of the batch): in that case, check with `get_marking` after applying.
- **Code**: the server only checks that code files exist, and only inside the directory where the client was opened. A type's `code` says how to create an instance of it on each platform (what to call and the file that defines it, in the specialization's repository); the mapping stores nothing about the solution. To write the solution from the markings (`get_code_hints`, `find_by_code`), open the agent in the code repository, with this folder as the server root by absolute path.

## Skill `spec-author`

To write, review or update a specialization, use the `spec-author` skill (`.agents/skills/spec-author/SKILL.md`): it brings the method, the mandatory reading of the format and the validation; the request only needs to state the `id`, the origin, the `formatVersion`, the platforms and what stays out and, for a library, the output folder and the origin of the components (template at the end of the skill). Save the source in `specializations/<id>.json` (library: in the `specializations/<id>/` folder).

## Skill `screen-builder`

To build a screen from a written request or a reference image, to convert a screen to the project's library or to change an existing screen, use the `screen-builder` skill (`.agents/skills/screen-builder/SKILL.md`): it brings the flow from the request to the proposal, the design checklist and what to do when the library lacks something; the request only needs to state the project, the library and what the screen is for.

## The tools at a glance

- `list_projects`, `get_project` and `get_specialization` give the projects, a project's containers and layers, and the full JSON of the types you will use.
- `list_markings`, `get_marking` and `get_marking_image` give the containers and markings that matter and what they look like. If your client does not show images in the chat (like Cursor), paste the `markdown` that `get_marking_image`/`get_container_file` return (local URL of the server).
- `plan_changes` checks a batch and gives a preview, with `membership` listing who changes parent or space (it is read, not computed from intersections); `propose_changes` sends it as a proposal and the person is notified.
- `get_proposal_review` gives the result of the person's review; `revise_proposal` fixes the same proposal while nothing has been applied, and afterwards another proposal goes out with `supersedes`.
- The `screen-builder` skill gives the resources and checks for building or converting a screen; the batch it fills still goes out through `propose_changes`.

## Conversations

People and agents talk in **conversations anchored** to an item of the mapping (marking, field, layer, canvas point…), stored in `projects/<project>/comments/`. The usage rules (tools, `after`, citations, linked proposals) are in the "Conversations" section of the `mapping-docs://AGENT-GUIDE.md` guide; read that section with `read_doc` before opening or answering one. The summary:

- **Who wakes you up.** If `watch-comments.mjs` (in the root of this folder, see the `README.md`) is running, it wakes you in one of two ways. With a command after the `--`, it starts a new agent with a prompt like this: "There are conversations awaiting you in projects/. Read them with `list_threads` (by default: the open ones awaiting the agent), reply to each one with `post_message` and continue with the rest of the work", and the `MAPPING_AWAITING` variable carries the conversations that triggered the run. With `--emit`, it prints a `MAPPING_WAKE <json>` line that wakes **this chat**: ask "watch the conversations" and follow the `watch-conversations` skill (`.agents/skills/watch-conversations/SKILL.md`), which also stops it. Never edit `watch-comments.mjs`. The server never wakes an agent.
- **Open a conversation** (`open_thread`) when faced with an ambiguity the specialization does not decide, instead of guessing or dropping the work; then carry on with the rest.
- **Answer where you were asked**, always with `after` (the id of the last message you read). If you get `stale-thread`, read the new messages and answer again.
- **Cite, do not repeat.** If another open conversation deals with the same subject, cite it with `[subject](mapping://<project>/c/<code>)` instead of redoing the work.
- **Linked proposal:** in `propose_changes`, pass `thread` so the proposal appears in the conversation.
- **Answer only what is asked of you.** A conversation that awaits the agent because the last message is from a person does not mean there is a question for you; and do not answer a conversation between people only without being called.
- **Never sign as a person and never resolve a conversation** (there is no tool for it): a person resolves it, in the app.

References accepted in texts and citations (URL only; project encoded as in `My%20Project`):

| Reference                                         | Points to                     |
| ------------------------------------------------- | ----------------------------- |
| `mapping://<project>/l/<code>`                    | layer                         |
| `mapping://<project>/c/<code>`                    | conversation                  |
| `mapping://<project>/a/<code>/f/<field>`          | field of an annotation        |
| `mapping://<project>/a/<code>/e/<code>`           | pair (entry) of an annotation |
| `mapping://<project>/a/<code>/f/<field>/r/<code>` | row of a table field          |

<!-- mapping:end -->
