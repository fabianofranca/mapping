# shared/

The **team's shared folder**: one folder outside the projects, where the people who work on several projects create their profile once. It is not a root of the MCP server and holds no project.

- `people/` holds the team's profiles (`<id>.json`, and the photo beside it), the same files as a project's `people/` (`docs/PEOPLE-FORMAT.md`).
- `mapping-shared.json` is the marker that makes the folder a shared folder, with its id. The **app creates it** when someone chooses this folder in **Settings** (Path from the project comes filled in with `../../shared`, which is where this folder is from `projects/<name>/`); do not write it by hand.
- Each project that uses the team declares it in its own `shared.json`, next to `mapping.json`, with this folder's id and the relative path to it. The app writes that file too.

The MCP server **reads** this folder and never writes it: `list_people` lists the team of a project, and the authors of the conversations show the profile's current name and role. It reads only the marker and `people/*.json`, never a photo, and only when the folder is inside the directory where the client was opened (that is, inside this workspace). It is committed with the projects, so a teammate who clones the workspace gets the same team.
