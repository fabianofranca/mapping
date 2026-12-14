// Messages of the library validator (`library.ts`, `libraryDrawing.ts`, `libraryIcons.ts`):
// code → template of today's pt-BR text, with `{parameters}`. The code is the key without the
// `model.` prefix that the interface uses. A phrase that varies by agreement or by case becomes one code per
// variant, with the whole text (never assembled from pieces).

export const libraryMessages = {
  // Package files
  'library.notReferenced': 'file not referenced by the specialization',
  'library.emptyDoc': 'empty document',
  // Malformed Catalog markdown blocks (`catalogMarkdownLint.ts`); warnings only
  'library.mdFrontUnclosed': 'line {line}: the front matter is not closed with ---',
  'library.mdFrontKey':
    'line {line}: unknown front matter key "{key}"; use tags, status or updated',
  'library.mdFrontTags': 'line {line}: at most {max} tags of up to {length} characters',
  'library.mdFrontLength': 'line {line}: at most {length} characters',
  'library.mdFrontTagsList':
    'line {line}: a tags list is not read; write the tags as tags: [a, b] or tags: a, b',
  'library.mdCallout':
    'line {line}: unknown callout "{kind}"; use NOTE, TIP, IMPORTANT, WARNING, CAUTION, DO or DONT',
  'library.mdCalloutSpace':
    'line {line}: put a space after "{kind}"; without it the quote shows as plain text',
  'library.mdFactsLine':
    'line {line}: a facts line needs label | value | hint (the hint is optional); the block shows as code',
  'library.mdFactsMax': 'line {line}: at most {max} facts; the block shows as code',
  'library.mdMore': '… and {count} more',
  'library.fileNotFound': 'file not found: {path}',
  'library.notRead': 'the file content was not read (expected the text)',
  'library.pluginTooLarge': 'the plugin is larger than {max} bytes ({size} bytes)',
  'library.invalidJson': 'invalid JSON: {detail}',
  'library.specFileNotFound': 'specialization file not found: {path}',
  'library.specNotFound':
    'no specialization found: the package needs a .json file with "format": "mapping-spec"',
  'library.specAmbiguous':
    'there are {count} specializations in the package ({files}): say which one to validate',
  'library.paramOutsideSignature': 'parameter outside the signature: "{name}"',
  'library.ignoreOutsideSignature': 'ignore name not in the sheet: "{name}"',
  'library.slotNotInComponent': 'slot does not exist in the component: {id}',
  'library.slotParameterRepeated':
    'two slots map to the same parameter "{parameter}": {first} and {second}',
  'library.componentNoSlotIds': 'slots: the component has no slot with an id',
  // `mapping-signature` sheets of the package (`librarySignature.ts`)
  'library.signatureNotRead': 'file could not be read: {path}',
  'library.signatureInvalid': '{reason}',
  'library.signatureNotCode': 'the signature of a code entry must be a code signature',
  'library.signatureNotDesign':
    'the signature must be a design signature of the system "{system}"',
  'library.signaturePlatformMismatch':
    'the signature is for the platform "{found}", but the code is for the platform "{expected}"',
  'library.signatureSymbolMismatch':
    'the signature symbol ("{found}") differs from the code symbol ("{expected}")',
  'library.signaturePathMismatch':
    'the signature file ("{found}") differs from the code path ("{expected}")',
  // Component and specialization
  'library.componentAlreadyUsed':
    'the file {path} is already the component of the type "{typeId}"',
  'library.noSlot': 'the component {path} has no slot',
  'library.slotMismatch':
    'the slot of the component {path} is "{slot}", not "{expected}"',
  'library.fieldUndeclared':
    'the drawing uses the field "{key}", which the type "{typeId}" does not declare',
  'library.containerFieldUnknown': 'field does not exist: $container.{name}',
  'library.fieldUnused':
    'the field "{key}" of the type "{typeId}" is not used by the drawing of the component {path}',
  'library.codeOnlyDrawn':
    'the field "{key}" of the type "{typeId}" is marked codeOnly but the drawing of the component {path} uses it',
  'library.previewNoField': 'the type "{typeId}" has no field "{key}"',
  'library.previewNotTable':
    '"{key}" is not a table of the type "{typeId}"; its preview must be a simple value',
  'library.inheritNoField': 'the type "{typeId}" has no field "{key}"',
  'library.inheritNotOffered':
    'no frame or component node of the library offers "{name}"',
  'library.inheritFieldKind':
    'the field "{key}" is a table or ref field and cannot inherit',
  'library.previewTableNotList':
    '"{key}" is a table of the type "{typeId}"; its preview must be a list of rows',
  'library.previewColumnUnknown':
    '"{column}" is not a column of the table "{key}" of the type "{typeId}"',
  'library.previewObjectNotObject':
    '"{key}" is an object field of the type "{typeId}"; its preview must be an object',
  'library.previewObjectKeyUnknown':
    '"{name}" is not a field of the object "{key}" of the type "{typeId}"',
  'library.fieldPathUnknown':
    'the drawing reads "{path}", which is not a field of the type "{typeId}"',
  'library.repeatNotTable':
    'the repeat repeats the rows of "{key}", which is a {fieldType} field of the type "{typeId}", not a table',
  'library.polylineNotTable':
    'the polyline draws the rows of "{key}", which is a {fieldType} field of the type "{typeId}", not a table',
  'library.joinNotTable':
    'the $join joins the rows of "{key}", which is a {fieldType} field of the type "{typeId}", not a table',
  'library.sumNotTable':
    'the $sum adds the rows of "{key}", which is a {fieldType} field of the type "{typeId}", not a table',
  'library.repeatRowUnknownColumn':
    'the row drawing uses "{name}", which is neither a column of the table "{key}" nor a field of the type "{typeId}"',
  'library.repeatRowUnknown':
    'the row drawing uses "{name}", which the type "{typeId}" does not declare',
  'library.rowsNotTable':
    '$rows counts the rows of "{key}", which is a {fieldType} field of the type "{typeId}", not a table',
  'library.imageColumnNotString':
    'the image src reads the column "{key}" of the table "{table}" of the type "{typeId}", which is {fieldType}, not string',
  'library.imageFieldNotString':
    'the image src reads "{key}", which is a {fieldType} field of the type "{typeId}", not string',
  'library.fontMissing':
    'file of the font "{family}" not found: {path}; the drawing uses the system font',
  // Package images (PNG, JPEG, WebP) cited by an `image` node's `src`
  'library.imageBadFormat': 'image is not PNG, JPEG or WebP: {path}',
  'library.imageTooHeavy': 'image larger than 1 MB: {path}',
  'library.imageTooWide': 'image larger than 2048 px: {path} ({width}×{height})',
  'library.imagesTooHeavy': 'the package images exceed 8 MB',
  'library.imageValueMissing': 'package image not found: {path}',
  'library.scrimMissing': 'the type "{typeId}" does not exist in the specialization',
  // Tokens: one code per pair (token type, expected type; `TOKEN_KIND_NAMES`)
  'library.tokenMissing':
    'the token "{name}" does not exist in the specialization tokens',
  'library.tokenWrongKind.color.number':
    'the token "{name}" is a color, but a number is expected here',
  'library.tokenWrongKind.color.family':
    'the token "{name}" is a color, but a font family is expected here',
  'library.tokenWrongKind.number.color':
    'the token "{name}" is a number, but a color is expected here',
  'library.tokenWrongKind.number.family':
    'the token "{name}" is a number, but a font family is expected here',
  'library.tokenWrongKind.family.color':
    'the token "{name}" is a font family, but a color is expected here',
  'library.tokenWrongKind.family.number':
    'the token "{name}" is a font family, but a number is expected here',
  // Named values read by a component (stage #1900): a field by dot, a whole composite, notices
  'library.tokenIsComposite':
    'the token "{name}" is a composite; read one field ({name}.<field>)',
  'library.tokenNoField': 'the token "{name}" has no field "{field}"',
  'library.tokenNotComposite': 'the token "{name}" is not a composite',
  'library.tokenFieldNotKey.font':
    'field "{field}" of the token "{name}" is not a key of font',
  'library.tokenFieldNotKey.shadow':
    'field "{field}" of the token "{name}" is not a key of shadow',
  'library.tokenDeprecated': 'the token "{name}" is deprecated: {note}',
  'library.tokenRemoved': 'the token "{name}" is removed: {note}',
  // Version contract
  'library.versionOtherSpec':
    'the previous version is of the specialization "{previous}", not "{id}"',
  'library.versionNotGrown':
    'the version did not grow: the previous one is {previous} and this one is {version}',
  'library.typeNotInVersion': 'the type "{typeId}" did not exist in version {version}',
  'library.roleNotInVersion':
    'the role "{role}" of the type "{typeId}" did not exist in version {version}',
  'library.fieldAlreadyInVersion':
    'the field "{key}" of the type "{typeId}" already exists in version {version}; add-field is for a field that enters or comes back (remove it first to clear its old values)',
  'library.fieldNotInVersion':
    'the field "{key}" of the type "{typeId}" did not exist in version {version}',
  'library.optionNotInVersion':
    '"{value}" was not an option of the field "{field}" in version {version}',
  // `component` node (`libraryComponentNodes.ts`)
  'library.componentNodeTypeMissing':
    'the type "{typeId}" does not exist in the specialization',
  'library.componentNodeNoComponent': 'the type "{typeId}" has no component',
  'library.componentNodeSlot':
    'the component of the type "{typeId}" has a slot and cannot be drawn by a component node',
  'library.componentNodeScreen':
    'the component of the type "{typeId}" draws in screen pixels and cannot be drawn by a component node',
  'library.componentNodeNoField': 'the type "{typeId}" has no field "{key}"',
  'library.componentNodeRequired': 'required field missing in values: {key}',
  'library.componentNodeNotOption': '"{value}" is not an option of the field "{key}"',
  'library.componentNodeTable':
    'the table field "{key}" only accepts { "$field": … } of a table field',
  'library.componentNodeObject':
    'the object field "{key}" only accepts { "$field": … } of an object field',
  'library.componentNodeRef': 'the ref field "{key}" cannot be given in values',
  'library.componentNodeCycle': 'component cycle: {cycle}',
  'library.componentNodeIdOpen':
    'the id of a component node must resolve to a known list of types: a literal, $field of an enum field, or $switch/$if with literal results',
  'library.drawingModeAxis':
    'the axis "{axis}" is not declared in the specialization tokens',
  'library.drawingModeEntry': 'the axis "{axis}" has no entry "{entry}"',
  'library.drawingModeOpen':
    'the drawing mode of a component node must resolve to a known list of entries: a literal, $field of an enum field, or $switch/$if with literal results',
  'library.componentNodeNoFieldAny': 'no type this node can draw has the field "{key}"',
  'library.componentNodeRequiredOf':
    'required field of "{typeId}" missing in values: {key}',
  // Pattern files (`patternFile.ts`, `libraryPatterns.ts`; `formatVersion` 32)
  'library.patternStatesShape': 'must be a list of states',
  'library.patternStatesMax': 'at most {max} states',
  'library.patternNoAlias': 'a pattern stores no alias',
  'library.patternOtherSpec': 'a pattern uses only the types of its own specialization',
  'library.patternRootSlot': 'the root of a pattern has no slot',
  'library.patternNoSlot': 'the type "{typeId}" has no slot "{slot}"',
  'library.patternNoSlotForChildren': 'the type "{typeId}" has no slot for children',
  'library.patternSlotNotAccepted': 'no slot of "{typeId}" accepts "{child}"',
  'library.patternSlotFull': 'the slot "{slot}" of "{typeId}" takes at most {max}',
  // Icons
  'library.iconMissing': 'the icon "{name}" does not exist in the icon set ({path})',
  'library.inlineFormatUnknown': 'unknown inline format: {id}',
  'library.iconUnverifiable':
    'the icon "{name}" cannot be checked: the specialization does not declare icons',
  'library.iconOptionMissing':
    'the option "{option}" of the field "{key}" is not in the icon set; the drawing falls back to the placeholder',
  'library.iconDefaultMissing':
    'the default "{name}" of the icon field "{key}" is not in the icon set; the drawing falls back to the placeholder',
  'library.iconSourceValueMissing':
    'the icon "{name}" that the source value "{from}" of the field "{key}" maps to is not in the icon set; the drawing falls back to the placeholder',
  'library.iconCodeValueMissing':
    'the icon "{name}" in the code values of the field "{key}" on the platform "{platform}" is not in the icon set',
  'library.iconEnumOptionMissing':
    'the old option "{option}" of the field "{key}", now an icon, is not in the icon set; a value stored with it falls back to the placeholder',
  'library.iconStyleMissing':
    'the icon "{name}" of the field "{key}" in the style "{style}" is not in the icon set; the drawing falls back to the placeholder',
  // Drawing proof, at the size the case's marking has once materialized: one code per case (default values,
  // preview, example), with and without mode.
  // The inner message (the engine's warning, with a code) goes into `{reason}`.
  'library.draw.defaults':
    'type "{typeId}", the default values, initial size {size}: {reason}',
  'library.draw.defaultsMode':
    'type "{typeId}", the default values, mode {mode}, initial size {size}: {reason}',
  'library.draw.preview': 'type "{typeId}", the preview, initial size {size}: {reason}',
  'library.draw.previewMode':
    'type "{typeId}", the preview, mode {mode}, initial size {size}: {reason}',
  'library.draw.example':
    'type "{typeId}", the example "{name}", initial size {size}: {reason}',
  'library.draw.exampleMode':
    'type "{typeId}", the example "{name}", mode {mode}, initial size {size}: {reason}',
  // A `sizing` axis that reads a field that is not a `number` one (decision 22 of #3136).
  'library.sizingField':
    'type "{typeId}": the {axis} of the sizing reads the field "{key}", which is not a number field; the axis cannot be resized',
  'library.drawFailed': 'failed to draw: {error}',
  'library.buildFailed':
    'could not build the library to prove the external system examples: {reason}',
  'library.buildFailedUnknown':
    'could not build the library to prove the external system examples: unknown reason',
  'library.systemExample': 'example "{name}" of the system "{system}": {reason}',
  'library.systemExampleType':
    'example "{name}" of the system "{system}": the node matches the type "{found}", not "{typeId}"',
  'library.originScreen': 'example screen "{name}" of the system "{system}": {reason}',
} as const;
