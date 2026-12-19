import { renderDesignGuide } from '../src/model/design/guideText';
import { SPEC_FORMAT_VERSION } from '../src/model/spec';
import { SCHEMA_VERSION } from '../src/model/types';
import agentGuide from '../docs/AGENT-GUIDE.md?raw';
import commentFormat from '../docs/COMMENT-FORMAT.md?raw';
import componentFormat from '../docs/COMPONENT-FORMAT.md?raw';
import format from '../docs/FORMAT.md?raw';
import model from '../docs/MODEL.md?raw';
import pluginFormat from '../docs/PLUGIN-FORMAT.md?raw';
import signatureFormat from '../docs/SIGNATURE-FORMAT.md?raw';
import specFormat from '../docs/SPEC-FORMAT.md?raw';
import treeFormat from '../docs/TREE-FORMAT.md?raw';

/** Documentation served as MCP resources. The text is embedded in the single file at build time. */
export interface DocResource {
  readonly name: string;
  readonly uri: string;
  readonly title: string;
  readonly description: string;
  readonly text: string;
}

export const DOC_RESOURCES: readonly DocResource[] = [
  {
    name: 'model',
    uri: 'mapping-docs://MODEL.md',
    title: 'Core model',
    description:
      'The whole Mapping model on one page, in generic terms: project, container, marking, layer, annotation, proposal; component, instance, property, variant, slot; token and mode; layout; how validation helps; and where each detail is. Read it first.',
    text: model,
  },
  {
    name: 'agent-guide',
    uri: 'mapping-docs://AGENT-GUIDE.md',
    title: 'Agent guide',
    description:
      'How to use the Mapping tools: what each tool gives, mapping:// references, cropping best practices.',
    text: agentGuide,
  },
  {
    name: 'format',
    uri: 'mapping-docs://FORMAT.md',
    title: 'mapping.json format',
    description: `Reference for mapping.json (schema v${SCHEMA_VERSION}): images, markings, layers, annotations, code references and external source.`,
    text: format,
  },
  {
    name: 'spec-format',
    uri: 'mapping-docs://SPEC-FORMAT.md',
    title: 'Specialization format',
    description: `Format of the specialization file (formatVersion 1 to ${SPEC_FORMAT_VERSION}): layers, annotation types, fields, references, platforms, sources and, in v4, the library package (components, documents, examples, sources, executable sources and version contract) and, in v8, suggestions in text fields; in v16, the signature sheets, fieldModels, calls and formats; in v17, the slots of a type (accepts, max) and code.slots; in v18, accessibility (role, label, touch target and parts of a type); in v19, the copy-field migration step; in v20, fileFormats (the file formats the specialization handles through a plugin of the package); in v21, container classes (containerClasses at the root, classes on a ready-made size of containers and appliesIn on a type) and accessibility.variants (role and label per case of an enum field); in v22, sources as plain data (origins refused, the plugin of a file format in its place); in v23, named values in tokens and token groups in suggestions; in v24, codeOnly on a field (a deliberately non-visual property: no library.fieldUnused warning, and library.codeOnlyDrawn if the drawing uses it), and the add-field migration step (a field that comes back after a remove-field); in v26, except in a clause of a slot's accepts (the types of a layer or of its groups, minus some), and fieldGroups on a type, group and visibleWhen on a field (field groups and conditional display in the Details panel only: the data, validation and MCP reads ignore them); in v27, accessibility.touchTarget.spacing (the WCAG 2.5.8 spacing opt-in, at the root and on a type: true needs mode visual and a square minimum); in v28, completion on a string field or column (rules that pick the words to suggest from the text before the cursor); in v36, arrows on a type (the look of the arrows that touch its markings: a dashed body, a dot or no head).`,
    text: specFormat,
  },
  {
    name: 'plugin-format',
    uri: 'mapping-docs://PLUGIN-FORMAT.md',
    title: 'File format plugin contract',
    description:
      'Contract (contract 1) of the plugin of a specialization file format (fileFormats): the script shape (generate and parse), the projection the plugin receives, the result it may return (the allowed operations), the limits of a call and the errors.',
    text: pluginFormat,
  },
  {
    name: 'signature-format',
    uri: 'mapping-docs://SIGNATURE-FORMAT.md',
    title: 'Signature sheet format',
    description:
      "Format of a component's signature sheet (mapping-signature, formatVersion 1): the source, the parameters with role, type, default and value, the factories and the documentation; the v16 specialization cites it in code.signature.",
    text: signatureFormat,
  },
  {
    name: 'component-format',
    uri: 'mapping-docs://COMPONENT-FORMAT.md',
    title: 'Component format',
    description:
      'Format of the library component file (mapping-component): template, sizes and sizing, expressions and warnings of the rendering engine.',
    text: componentFormat,
  },
  {
    name: 'comment-format',
    uri: 'mapping-docs://COMMENT-FORMAT.md',
    title: 'Conversation format',
    description:
      'Format of the anchored conversation (mapping-thread, formatVersion 1 and 2): the file in comments/, the messages, the nine anchors, what is derived (awaiting, subject, orphan), who writes what, the reference grammar and the citation.',
    text: commentFormat,
  },
  {
    name: 'tree-format',
    uri: 'mapping-docs://TREE-FORMAT.md',
    title: 'Intent tree format',
    description:
      'Format of the intent tree: a screen as a type, its values and its children with no geometry: the node and its keys, what a tree creates (the same project as a list of create_marking operations), the problems by node and their codes, the limits and the compatibility rule.',
    text: treeFormat,
  },
  {
    name: 'design-guide',
    uri: 'mapping-docs://DESIGN-GUIDE.md',
    title: 'Design guide',
    description:
      "The generic design guide: twelve topics and 53 rules (eight of them `must`, from WCAG 2.2), each with its sentence, why it matters, how to check it, a good and a bad example, its parameters and, on a `must` rule, its WCAG 2.2 criterion. `get_design_guidance` gives the same rules with the library's own values on top. A last reading chapter, 'Beyond correctness', is not a rule (no id, no severity, no audit): visual identity, emphasis, data visualization and journeys across screens, to think with before building a screen.",
    text: renderDesignGuide(),
  },
];
