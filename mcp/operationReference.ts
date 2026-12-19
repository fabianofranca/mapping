import { z } from 'zod';
import { ToolError } from './errors';
import { OPERATION_NAMES, operationSchema, type OperationName } from './operations';

// `get_operations` (stage #4002, B1, decision 13): the tools list the op names only; the shape of each
// operation is read here, on demand. The JSON Schemas are the ones `tools/list` carried before the lean
// `operations` item (the same conversion the SDK applies to a tool's input schema).

/** The most operations one `get_operations` call returns the schema of. */
export const MAX_REFERENCE_OPS = 20;

/** One line per operation. A `Record` over every op name: a new operation is a type error until it has its line. */
const SUMMARIES: Record<OperationName, string> = {
  update_project: 'Changes the project-wide drawing mode and reading direction.',
  set_platform_repo: 'Sets where a code platform lives (local path and URL template).',
  remove_platform_repo: 'Removes the repository declared for a code platform.',
  set_doc_repo: 'Sets where the documentation of a specialization lives.',
  remove_doc_repo: 'Removes the documentation repository of a specialization.',
  create_layer:
    'Creates a free layer (it lives only while it has annotations), optionally with an `icon` (a marker on the canvas).',
  update_layer: 'Renames, recolors or sets (`null` removes) the `icon` of a layer.',
  move_layer: 'Accepted and changes nothing: the layer order follows the creation order.',
  delete_layer: 'Deletes a layer and its annotations.',
  add_page: 'Adds a page to the project.',
  update_page: 'Renames a page or changes its details.',
  delete_page: 'Deletes a page.',
  move_to_page: 'Moves containers or canvas markings to another page.',
  create_icon_pack: 'Creates a project icon pack.',
  update_icon_pack: 'Changes a project icon pack.',
  delete_icon_pack: 'Deletes a project icon pack.',
  add_perspective:
    'Adds a "For everyone" perspective (a crop of the canvas per audience).',
  rename_perspective: 'Renames a perspective.',
  delete_perspective: 'Deletes a perspective.',
  send_to_perspective: 'Puts roots (containers or canvas markings) in a perspective.',
  remove_from_perspective: 'Takes roots out of a perspective.',
  move_in_perspective: 'Moves a root inside a perspective.',
  create_style: 'Creates a type style (values shared by the annotations that use it).',
  update_style: 'Changes a type style.',
  delete_style: 'Deletes a type style and detaches the annotations that use it.',
  create_tag: 'Creates a tag in a tag set.',
  update_tag: 'Changes a tag (a name the set already has merges the two).',
  delete_tag: 'Deletes a tag; it leaves every value.',
  apply_specialization: 'Applies a specialization (a library package) to the project.',
  update_specialization: 'Updates an applied specialization to a new package.',
  remove_specialization: 'Removes an applied specialization.',
  add_container: 'Adds a container: an image or just a background color, with a size.',
  add_image:
    'Old, accepted with a `deprecated-op` warning: use `add_container` (creates a container from an image).',
  add_blank_image:
    'Old, accepted with a `deprecated-op` warning: use `add_container` (a blank container of a size and color).',
  update_container: 'Changes a container: name, size, background, details.',
  update_image: 'Old, accepted with a `deprecated-op` warning: use `update_container`.',
  replace_container: 'Replaces the contents of a container, keeping its markings.',
  replace_image: 'Old, accepted with a `deprecated-op` warning: use `replace_container`.',
  arrange_containers:
    'Lays containers out in a grid (order, columns, gap); the arrows keep their ends.',
  delete_container: 'Deletes a container and what is inside it.',
  delete_image: 'Old, accepted with a `deprecated-op` warning: use `delete_container`.',
  create_marking: 'Creates a rectangular marking in a container, with its annotations.',
  import_measured: 'Creates the markings of a measured screen from a measurement file.',
  create_tree: 'Creates a whole screen (a tree of instances) in one operation.',
  update_tree:
    'Changes a screen that exists, keeping the instances the edited tree cites.',
  import_format: 'Imports a file through a format plugin.',
  wrap_items: 'Wraps items in a new marking.',
  move_marking: 'Moves a marking, to a position or into another parent.',
  fit_marking: 'Corrects a marking whose size differs from its materialization.',
  arrange_marking: 'Accepted and does nothing (it warns): the layout is automatic.',
  snap_to_anchor: 'Snaps an anchored marking against its target.',
  update_marking: 'Changes a marking: name, position, anchor, flags.',
  delete_marking: 'Deletes a marking and what depends on it.',
  create_arrow: 'Creates an arrow that points from one marking to another.',
  update_arrow: 'Changes an arrow.',
  delete_arrow: 'Deletes an arrow.',
  create_annotation: 'Adds an annotation (a type with its values) to a marking.',
  update_annotation: 'Changes the values of an annotation.',
  delete_annotation: 'Deletes an annotation with the ones linked to it.',
};

/** Every operation with its one line, in the order of the schema. */
export function listOperations(): { op: OperationName; description: string }[] {
  return OPERATION_NAMES.map((op) => ({ op, description: SUMMARIES[op] }));
}

/** The JSON Schema of one operation: the one its entry in a tool's input schema had. */
function schemaOf(name: OperationName): unknown {
  const option = operationSchema.options.find((o) => o.shape.op.value === name)!;
  return JSON.parse(
    JSON.stringify(z.toJSONSchema(option, { target: 'draft-7', io: 'input' })),
  );
}

/** `get_operations({ ops? })`: the list, or the schemas of the asked ops (an unknown name is `invalid-arguments`). */
export function operationReference(
  ops: readonly string[] | undefined,
): Record<string, unknown> {
  if (ops === undefined || ops.length === 0) {
    return {
      operations: listOperations(),
      hint: 'Call get_operations with `ops` (up to 20 names) for the JSON Schema of the operations you use.',
    };
  }
  const known = new Set<string>(OPERATION_NAMES);
  const unknown = ops.filter((op) => !known.has(op));
  if (unknown.length > 0) {
    throw new ToolError(
      'invalid-arguments',
      `unknown operation${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}; the operations are ${OPERATION_NAMES.join(', ')}`,
      { unknown },
    );
  }
  const schemas: Record<string, unknown> = {};
  for (const op of ops as OperationName[]) schemas[op] = schemaOf(op);
  return { schemas };
}
