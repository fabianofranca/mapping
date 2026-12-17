import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { DOC_RESOURCES } from './docs';
import type { ImageServer } from './imageServer';
import { Roots } from './paths';
import { registerTools } from './tools';
import { BUILD_VERSION, SERVER_NAME } from './version';

export interface ServerConfig {
  /** Roots already resolved (absolute paths). */
  readonly roots: readonly string[];
  /** Read-only scratch folders already resolved (absolute): the batch's `operationsFile` and images. */
  readonly scratch?: readonly string[];
  /** Working directory of the client (default: the process's). Limits the check of code files. */
  readonly workDir?: string;
  /** Local HTTP server for images (`null`/absent: off). */
  readonly images?: ImageServer | null;
}

const INSTRUCTIONS = `Mapping server: reads and changes mapping projects over containers (each with an image or just a background color; rectangular markings, layers and annotations) stored in a folder.
Start with list_projects. Read the resource mapping-docs://MODEL.md first: the whole model on one page, with where each detail is. The other documents are large: read them by section with read_doc, starting from its index (read_doc({ doc: "AGENT-GUIDE.md" }) lists every heading with its slug and bytes), and not as whole resources. Items are cited by references mapping://<project>/<m|i|a|l|c>/<code>; pass them to get_marking, get_annotation, get_container and resolve (the letter "i" is the container, "l" the layer, "c" the conversation; an annotation's field, pair and row are a/<code>/f/<field>, /e/<code> and /r/<code>; a subfield of an object is one /f/<key> per object level, mixed with the row levels (a nested row repeats /f/<column>/r/<code> per level, at most 4 rows; a subfield below a row ends the address with /f/<key>)). To see a marking, use get_marking_image (a crop, or the whole container with the marking outlined) and get_container_file.
To write the solution from a marking, use get_code_hints(ref, platform): it gives the calls to write, with the instantiation code of each type (symbol: what you call; definition: the file that defines it, to read the signature) and the arguments of each annotation; each library's repository is in the specialization (platforms[].repo) and the local clone is in the project. To find the types (and the markings) that are instantiated with a file or symbol, use find_by_code. The server never reads or writes code files: it only checks that they exist.
You never write the project: to change it, validate the batch with plan_changes (preview, nothing is written; render_container and render_marking also draw a batch or an open proposal before it is applied) and send it with propose_changes, which writes a PROPOSAL (mapping://<project>/p/<code>) for the user to review in the app. Notify them, wait for the review to finish (get_proposal), read get_proposal_review and fix it in the same proposal with revise_proposal (while nothing has been applied) or, afterwards, by sending another proposal with supersedes. On re-exports, use source on containers and markings and find_by_source / find_types_by_source. validate_specialization validates a specialization file.
Conversations: people comment on items in the app, and list_threads (with no filter, the open ones waiting for you) and get_thread show them. When facing an ambiguity that the specialization does not settle, open a conversation with open_thread on the item and carry on with the rest; reply with post_message, always with after = the id of the last message read (stale-thread: a new message came in, nothing was written). Link a proposal to the conversation with the thread argument of propose_changes; to wait for a new question, repeat wait_for_comment (at most 50 s per call). You never resolve, reopen or delete a conversation and never sign as a person. list_people gives the project's team (name, email, role; read only): the authors in conversations already show their current name and role, and you never write people.
Marking coordinates are always in pixels of the container (the original image, when it has a file). For the typical flow, call read_doc({ doc: "AGENT-GUIDE.md", section: "Typical flow" }). Before building or reviewing a screen, read get_design_guidance: the design rules with their ids, and what each library declares or the server inferred. After building or changing a screen, read audit_container on it (also on a batch or an open proposal before you propose): the measured findings, each tied to a rule id; they inform and never block. To build a screen from a written request or a reference image, follow "Building a screen" in the guide. To choose a component for a job, call search_components before reading the components one by one. list_patterns lists the screen patterns of the libraries in scope and the screens the project already has, ranked by a question; get_pattern returns one pattern's tree and states in the form create_tree takes. translate_roles translates a tree of roles the caller wrote into the types of the libraries in scope, returns the tree in the form create_tree takes and lists the nodes it found no type for.`;

export function createServer(config: ServerConfig): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: BUILD_VERSION },
    { instructions: INSTRUCTIONS },
  );
  registerTools(
    server,
    new Roots(config.roots, config.workDir, config.scratch),
    config.images ?? null,
  );
  for (const doc of DOC_RESOURCES) {
    server.registerResource(
      doc.name,
      doc.uri,
      { title: doc.title, description: doc.description, mimeType: 'text/markdown' },
      (uri) => ({
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: doc.text }],
      }),
    );
  }
  return server;
}
