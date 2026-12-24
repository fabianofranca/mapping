// Specialization messages (`src/model/spec.ts`): code → template of today's pt-BR text, with
// `{parameters}`. `parseSpec` finds the code of a fixed message by its exact text (the entries
// without `{}`), of one with a parameter by `params.messageCode` in `addIssue`, and gives zod's default
// texts the code `spec.zod.<zod code>` (their template is a translation, not the `message`).
// A text belongs to a single code among the fixed entries.

export const specMessages = {
  // Text, format and values
  'spec.required': 'required',
  'spec.mustBeText': 'must be text',
  'spec.mustBeBoolean': 'must be true or false',
  'spec.mustBeObject': 'must be an object',
  'spec.notEmpty': 'cannot be empty',
  'spec.colorInvalid': 'invalid color; use the format #RRGGBB',
  'spec.backgroundInvalid':
    'invalid background; use #RRGGBB or { "$token": "name" } with a token name',
  // A token read as a color (container preset and origin screen background, `formatVersion` 23)
  'spec.tokenMissing': 'the token "{name}" does not exist in the specialization tokens',
  'spec.tokenNumberNotColor':
    'the token "{name}" is a number, but a color is expected here',
  'spec.tokenFamilyNotColor':
    'the token "{name}" is a font family, but a color is expected here',
  'spec.tokenCompositeNotColor':
    'the token "{name}" is a composite, but a color is expected here',
  'spec.tagInvalid': 'invalid tag; use [a-z0-9-]+',
  'spec.keyInvalid': 'invalid key; use only [A-Za-z0-9_], without spaces',
  'spec.keyReserved': 'a key cannot start with "_" (reserved)',
  'spec.platformIdInvalid': 'invalid platform id; use [a-z0-9-]+',
  'spec.fieldTypeInvalid':
    '"{value}" is invalid; use "string", "number", "date", "enum", "color", "icon", "table" or "ref"',
  'spec.dateInvalid': 'invalid date; use YYYY-MM-DD',
  'spec.dateNonexistent': 'nonexistent date',
  'spec.packagePathInvalid':
    'invalid path: use a path relative to the specialization folder, with "/", without "." or ".." and without a drive (e.g. components/button.json)',
  'spec.invalidExtension': 'invalid extension: expected {exts}',
  'spec.unknownKeys': 'unknown property: {keys}',
  // Sources, acceptance and notices
  'spec.typeSourceNeedsIdOrName': 'needs "id" or "name"',
  'spec.acceptsAnnotationsEmpty':
    'cannot be empty; remove the key or list at least one item',
  'spec.acceptsNeedsOne': 'needs at least one tag, "free": true or "annotations"',
  'spec.noticeKindInvalid':
    '"{value}" is invalid; use "removed", "deprecated", "diverges" or "pending"',
  'spec.noticeKindShape': 'must be "removed", "deprecated", "diverges" or "pending"',
  'spec.noticeRepeated': 'repeated notice',
  // Field values
  'spec.valueMustBeNumber': 'the value must be a number',
  'spec.valueMustBeDate': 'must be a valid date YYYY-MM-DD',
  'spec.valueMustBeOption': 'must be one of the options',
  'spec.valueMustBeIcon': 'must be an icon name or <pack>:<name>',
  'spec.valueNotForTable': 'does not exist for table',
  'spec.valueNotForRef': 'does not exist for ref',
  // Suggestions
  'spec.suggestionsEmpty':
    'cannot be empty; remove the key or list at least one suggestion',
  'spec.suggestionsMax': 'at most {max} suggestions',
  'spec.suggestionsBlank': 'suggestions cannot be empty',
  'spec.suggestionsTrim': 'suggestions cannot have spaces at the start or the end',
  'spec.suggestionsRepeated': 'repeated suggestions',
  'spec.suggestionsNotText': 'suggestions of a string field are texts',
  'spec.suggestionsNotNumber': 'suggestions of a number field are finite numbers',
  'spec.suggestionsGroupEmpty': 'no token in group "{group}"',
  'spec.suggestionsTokenNotText':
    'the token "{name}" of group "{group}" is not fixed text',
  // Completion rules (`completion`, `formatVersion` 28)
  'spec.completionRulesShape': 'must be a list of rules',
  'spec.completionRulesMax': 'at most {max} rules',
  'spec.completionItemsShape': 'must be a list of texts or an object of lists',
  'spec.completionAfterMax': 'at most {max} characters',
  'spec.completionNeedsGroup': 'a rule needs a capture group for the typed text',
  'spec.completionPatternUnsupported':
    'not supported in a completion pattern: {construct}',
  'spec.completionPatternInvalid': 'invalid pattern: {reason}',
  'spec.completionRepeatMax': 'repeat count above 100',
  'spec.completionItemsMapNeedsBy': 'an items map needs itemsBy',
  'spec.completionItemsByNeedsMap': 'itemsBy needs an items map',
  'spec.completionItemsByUnknown': '"{name}" is not a named group of after',
  'spec.completionInsertUnknown': 'unknown placeholder: {placeholder}',
  'spec.completionInsertZeroMany': '$0 more than once',
  'spec.completionInsertBreak': 'insert cannot have a line break',
  // Fields and columns
  'spec.columnTypeNotAllowed':
    '"{type}" is not allowed inside a table; use "string", "number", "date", "enum", "color", "icon" or "ref"',
  // A table or object that would be level 5 (`NESTING_MAX_DEPTH` is 4; the top-level field is level 1)
  'spec.nestingTooDeep':
    'a field nests at most 4 levels of tables and objects; the top-level field is level 1',
  'spec.optionsRequired': 'required and not empty in an enum',
  'spec.optionsBlank': 'options cannot be empty',
  'spec.optionsRepeated': 'repeated options',
  'spec.onlyStringField': 'only allowed in a string field or column',
  'spec.onlyStringOrNumberField': 'only allowed in a string or number field or column',
  // `formatVersion` 39
  'spec.onlyPersonField': 'only allowed in a person field',
  'spec.notTypeField': '"{key}" is not a field of the type',
  'spec.linkedRefNotColumn': '"{key}" is not a column of the table',
  'spec.linkedRefNotRefField': '"{key}" must be a ref field',
  'spec.linkedRefNotRefColumn': '"{key}" must be a ref column',
  'spec.onlyTable': 'only allowed in a table',
  'spec.onlyRef': 'only allowed in a ref',
  'spec.notAllowedForFieldType': 'not allowed in this field type',
  'spec.acceptsRequired': 'required in a ref',
  'spec.refNoTags': 'a ref cannot have tags',
  'spec.valuesOnlyEnum': 'only allowed in enum fields',
  'spec.notInOptions': '"{value}" is not in the options',
  'spec.columnNoTags': 'columns have no tags; use "tags" on the table',
  'spec.keyRepeated': 'key "{key}" repeated',
  'spec.columnsRequired': 'required and not empty in a table',
  // The `object` field (`formatVersion` 35)
  'spec.objectFieldsRequired': 'required and not empty in an object',
  'spec.objectKeyNotAllowed':
    '"{key}" is not allowed in an object; declare it on its inner fields',
  'spec.onlyObject': 'only allowed in an object',
  'spec.topLevelFieldOnly': 'only valid on a top-level field',
  'spec.visibleWhenUnknownSibling':
    'the field "{key}" is not a sibling in the same object',
  'spec.innerNoTags': 'a field inside a table has no tags; use "tags" on the table',
  'spec.innerTypeNotAllowed': '"{type}" is not allowed inside an object',
  'spec.linkedRefNotInnerField': '"{key}" is not a field of the object',
  // Tag sets (`tagSet`, `set`)
  'spec.tagSetKey':
    'a tagSet field needs a "set" of lowercase letters, digits and hyphens ([a-z0-9][a-z0-9-]*), and only a tagSet takes one',
  'spec.tagSetTopLevel': 'a tagSet is only allowed on a top-level field',
  // Custom table columns (`customColumns`, `sections`, `fixed`)
  'spec.customColumnType':
    'a column of a table with customColumns is a string or a number, not "{type}"',
  'spec.requiredNotFixed': 'only a fixed column can be required',
  'spec.fixedNeedsCustomColumns':
    'only allowed on a column of a table with customColumns',
  'spec.customColumnsNested': 'only allowed on a top-level table',
  'spec.rowLabelRequired': 'required in a table with tags',
  'spec.rowLabelNotStringColumn': '"{key}" must be a string column of the table',
  // Instantiation code (`code`)
  'spec.codePathInvalid':
    'invalid path: use a path relative to the repository root, with "/", without "." or ".." and without a drive (e.g. app/src/Main.kt)',
  'spec.codeFieldNotEnum': '"{key}" must be an enum field of the type',
  'spec.notInOptionsOf': '"{value}" is not in the options of "{field}"',
  'spec.variantsNoCases': 'declare at least one case',
  'spec.variantsEmptyCase':
    'empty case: declare symbol, path, params, values, rows or notes',
  // `code.<platform>.rows` (`SPEC_ROWS_ICONS_FORMAT_VERSION`)
  'spec.rowsNotTable': '"{key}" is not a table field',
  'spec.rowsNotColumn': '"{key}" is not a column of "{table}"',
  'spec.rowsOneOf': 'declare exactly one of symbol or map',
  'spec.rowsValuesNotEnum': '"{key}" must be an enum or icon column of the table',
  'spec.rowsMapSame': 'the key and value columns of a map must be two different columns',
  'spec.rowsMapOnlySymbol': 'only allowed with symbol, not with map',
  // Examples
  'spec.exampleValueShape':
    'must be text, a number or null (or a list of rows in a table field, or an object in an object field)',
  'spec.exampleNameRepeated': 'name "{name}" repeated',
  'spec.exampleBothModes':
    'use "values" or "system" with "file", not both modes together',
  'spec.exampleNoMode': 'needs "values" or "system" with "file"',
  'spec.exampleNeedsValues': 'needs "values"',
  'spec.requiredWithFile': 'required with "file"',
  'spec.requiredWithSystem': 'required with "system"',
  'spec.exampleRefNoValue': 'a "ref" field takes no value in an example',
  'spec.exampleTableNeedsRows': 'a "table" field takes only the list of rows',
  'spec.exampleRowNotObject': 'must be an object (column → value)',
  'spec.exampleNotColumn': '"{key}" is not a column of "{field}"',
  'spec.exampleRefCell': 'a "ref" column takes no value in an example',
  'spec.exampleObjectNeedsObject':
    'an "object" field takes only an object (field → value)',
  'spec.exampleNotInnerField': '"{key}" is not a field of "{field}"',
  // Where it applies
  'spec.appliesToEmpty': 'cannot be empty; use "marking", "arrow" or both',
  'spec.repeatedValues': 'repeated values',
  'spec.arrowOnlyNoComponent': 'an arrow-only type cannot have a component',
  'spec.arrowOnlyNoFloating': 'an arrow-only type cannot have floating',
  'spec.arrowOnlyNoDecorative': 'an arrow-only type cannot have decorative',
  'spec.decorativeFloating': 'a decorative type cannot also be floating',
  'spec.decorativeStructural': 'a decorative type cannot also be structural',
  'spec.appliesToInvalid': '"{value}" is invalid; use "marking" or "arrow"',
  'spec.appliesToShape': 'must be "marking" or "arrow"',
  // Allowed children, documents, roles and groups
  'spec.groupsEmpty': 'cannot be empty; remove the key or list at least one group',
  'spec.groupsList': 'must be a list of group ids',
  'spec.allowedChildShape': 'must be a type id (text) or a clause { layer, groups }',
  'spec.slotAcceptShape':
    'must be a type id (text) or a clause { layer, groups, except }',
  'spec.exceptEmpty': 'cannot be empty; remove the key or list at least one type',
  'spec.exceptList': 'must be a list of type ids',
  'spec.exceptNotInClause': 'the type "{typeId}" is not covered by this clause',
  // Field groups and conditional display (`formatVersion` 26)
  'spec.fieldGroupUnknown': 'the field group "{group}" is not declared in fieldGroups',
  'spec.fieldGroupEmpty': 'the field group "{group}" has no field',
  'spec.fieldGroupIdInvalid': 'invalid field group id; use [a-z0-9-]+',
  'spec.topLevelOnly': 'only valid on a field, not on a table column',
  // Field resources (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`, stage #5100)
  'spec.swatchesOnlyColor': 'only allowed in a color field or column',
  'spec.swatchesCount': 'must list 1 to {max} colors',
  'spec.swatchesRepeated': '"{value}" is repeated',
  'spec.migrationNotCustomColumns':
    'field "{key}" of type "{typeId}" must be a table with "customColumns" in this version',
  'spec.migrationNotSections':
    'field "{key}" of type "{typeId}" must be a table with "sections" in this version',
  'spec.migrationColumnRepeated': 'column "{key}" is already listed in this step',
  'spec.migrationFieldTopLevel':
    '"{key}" is not a top-level field: custom-columns and section-rows only apply to a top-level table',
  'spec.notAColor': '"{value}" is not a #RRGGBB color',
  'spec.mapValuesNotIcon': '"{value}" is not an icon name',
  'spec.formatHexNotColor': '{placeholder} only works on a color field',
  'spec.visibleWhenUnknownField': 'the field "{key}" does not exist in the type',
  'spec.visibleWhenSelf': "a field's visibleWhen cannot cite the field itself",
  'spec.visibleWhenOwnGroup':
    "a group's visibleWhen cannot cite a field of the group: {key}",
  'spec.visibleWhenFieldType':
    'visibleWhen only cites enum, string or number fields: "{key}" is {type}',
  'spec.visibleWhenInnerKey':
    '"{key}" is not allowed in the visibleWhen of an inner field of an object',
  'spec.visibleWhenAnyList': '"$any" must be a list of one or more conditions',
  'spec.visibleWhenAnyNested': '"$any" cannot be inside another "$any"',
  'spec.visibleWhenStyleBoolean': '"$style" must be true or false',
  'spec.visibleWhenRequired':
    'a required field cannot be hidden: remove required or visibleWhen',
  'spec.docShape': 'must be text (a package file) or an object { repo, path }',
  'spec.docPathInvalid':
    'invalid path: use a path relative to the repository root, with "/", without "." or ".." and without a drive (e.g. components/button.md)',
  'spec.docAnchor': 'cannot have "#" (anchor)',
  'spec.childRolesLabelNeedsRoles': 'only allowed with childRoles',
  'spec.childRolesNeedsChildren': 'only allowed in a type with allowedChildren',
  'spec.childRolesEmpty': 'cannot be empty; remove the key or declare at least one role',
  'spec.idRepeated': 'id "{id}" repeated',
  'spec.groupRepeated': 'group "{group}" repeated',
  'spec.slotIdInvalid': 'invalid slot id; use [a-z][a-zA-Z0-9_-]*',
  'spec.accessibilityRoleInvalid': 'role "{value}" is invalid; use {roles}',
  'spec.accessibilityVariantEmptyCase': 'empty case: declare role or label',
  'spec.accessibilityTouchNeedsRole': 'touchTarget: only valid with an interactive role',
  'spec.accessibilityLabelFieldMissing': 'label: field does not exist: {key}',
  'spec.accessibilityLabelFieldType': 'label: field {key} must be string or enum',
  'spec.accessibilityLabelOtherTable':
    'label: {key} belongs to another table; use columns of {table}',
  'spec.accessibilityPartWhenInvalid':
    'when: "{when}" is neither a field nor a table of the type',
  'spec.accessibilityPartColumnMissing': 'when: the table {table} has no column {column}',
  'spec.accessibilityPartNoTouch': 'a part has no touch target',
  'spec.touchSpacingNeedsVisual': 'spacing: only valid with mode "visual"',
  'spec.touchSpacingNeedsSquare': 'spacing: needs width equal to height',
  'spec.accessibilityLabelFieldsEmpty': 'cannot be empty; list at least one field',
  // Types
  'spec.structuralNoComponent':
    'a structural type does not draw: it cannot have a component',
  'spec.labelFieldNotString': '"{key}" must be a string field of the type',
  // Repositories, platforms, containers, sources and migrations (file shapes)
  'spec.urlInvalid': 'must start with http:// or https://, without spaces',
  'spec.urlTemplateNeedsPath': 'must contain {path}',
  'spec.repoIdInvalid': 'invalid repository id; use [a-z0-9-]+',
  'spec.documentIdInvalid': 'invalid document id; use [a-z0-9-]+',
  'spec.mustBeNumber': 'must be a number',
  'spec.mustBeInteger': 'must be an integer',
  'spec.minOne': 'must be >= 1',
  'spec.containerSideMax': 'must be <= {max}',
  'spec.containerIdInvalid': 'invalid container id; use [a-z0-9-]+',
  'spec.fontWeightInvalid':
    'invalid weight; use an integer from {min} to {max} or a range "100 900" (the first smaller than the second)',
  'spec.fontStyleInvalid': 'invalid style; use "normal" or "italic"',
  'spec.mustBeTextOrNumber': 'must be text or a number',
  'spec.migrationModeRemoveType': 'use "convert" or "delete"',
  'spec.migrationModeRemoveRole': 'use "clear" or "unlink"',
  'spec.migrationPropertyInvalid':
    'use "weight", "align", "justify", "span" or "weightFill"',
  'spec.migrationOpInvalid':
    'invalid "op"; use "rename-type", "remove-type", "rename-field", "remove-field", "map-values", "fill-field", "rename-role", "remove-role", "set-role", "copy-field", "add-field", "custom-columns", "section-rows", "field-to-marking", "rows-to-children", "fields-to-children" or "fields-to-anchor"',
  'spec.notEmptyList': 'cannot be an empty list',
  'spec.copyFieldWhenValue': 'must be text, a number or a non-empty list of them',
  'spec.copyFieldWhenKind':
    'a "table", "object" or "ref" field cannot be tested in "when"',
  'spec.copyFieldSame': '"from" and "to" cannot be the same field',
  'spec.copyFieldMixed':
    '"from" and "to" must be in the same row scope: neither inside a table, or both inside the same table',
  'spec.copyFieldTable':
    'a "table" field cannot be copied; use a column ("table.column")',
  'spec.formatInvalid': 'must be "{format}"',
  'spec.formatVersionInvalid': 'must be {versions} or {last}',
  // Format version, external sources and fonts (typefaces)
  'spec.onlyFormat': 'only allowed with formatVersion {version}',
  // Platform layout (`platforms[].layout`, `formatVersion` 46; `weightFill` from 47)
  'spec.fieldToMarkingValues':
    '"values" only applies to the "align", "justify" and "weightFill" properties',
  // Steps that create markings (`formatVersion` 49)
  'spec.childTypeNoComponent':
    '"{typeId}" does not draw a component, so it cannot be a child marking',
  'spec.slotNotOfType': '"{slot}" is not a slot of the type "{typeId}"',
  'spec.slotNotAccepting':
    'the slot "{slot}" of "{typeId}" does not accept "{childType}"',
  'spec.fieldToMarkingTarget': '"{value}" is not one of start, center, end or stretch',
  'spec.fieldToMarkingBoolean': '"{value}" is not "true" or "false"',
  'spec.layoutWeightFillValue': 'must be "true" or "false"',
  'spec.layoutType': 'unknown layout type "{key}"; use row, column, grid or none',
  'spec.layoutKey': 'unknown layout key "{key}"; use weight, align, justify or span',
  'spec.layoutPlaceholder':
    'unknown placeholder "{name}"; use weight, align, justify, span, place or weightFill',
  'spec.onlyUpToFormat': 'only allowed up to formatVersion {version}',
  'spec.nullNeedsBaseKey': 'null only removes a key the base declares',
  'spec.sourceNeedsNameOrPath': 'required when there is no path',
  // File formats (`fileFormats`, formatVersion 20)
  'spec.fileFormatsShape': 'must be a list of file formats',
  'spec.fileFormatExamplesShape': 'must be a list of examples',
  'spec.fileFormatKeyUnknown': 'unknown key: {key}',
  'spec.fileFormatIdInvalid': 'invalid id; use [a-z0-9][a-z0-9-]*',
  'spec.fileFormatExtensionInvalid':
    'invalid extension; use [a-z0-9]+ (lowercase, without the dot)',
  'spec.fileFormatContractInvalid': 'must be 1',
  'spec.fileFormatScopeInvalid': 'invalid scope; use "project", "container" or "marking"',
  // Container classes (`containerClasses`, `classes` on a ready-made size, `appliesIn`; formatVersion 21)
  'spec.containerClassSetsShape': 'must be a list of container class sets',
  'spec.containerClassListShape': 'must be a list of classes',
  'spec.containerClassKeyUnknown': 'unknown key: {key}',
  'spec.containerClassIdInvalid': 'invalid id; use [a-z0-9-]+',
  'spec.containerClassIdReserved':
    'reserved name: width and height are read by $container.width and $container.height',
  'spec.containerClassByInvalid': 'must be "width" or "height"',
  'spec.containerClassBelowInvalid': 'must be a number greater than 0',
  'spec.containerClassBelowRequired': 'below is required in every class but the last',
  'spec.containerClassLastBelow': 'the last class has no below',
  'spec.containerClassBelowIncrease': 'below must increase along the list',
  'spec.containerClassBelowNotComputed': 'below only in a set with by',
  'spec.containerClassSetMissing': 'the set "{set}" does not exist',
  'spec.containerClassSetComputed':
    'the set "{set}" is computed by {by}: it is not chosen',
  'spec.containerClassNotInSet': '"{class}" is not a class of "{set}"',
  'spec.appliesInNotInContainer':
    'appliesIn only on a type that applies to markings in a container',
  'spec.sourceOnlyOrigins': 'only allowed in a system declared in origins',
  'spec.sourceIgnoreOriginsOrSignature':
    'only allowed in a system declared in origins or next to signature',
  'spec.sourcePathRequired': 'required in a system declared in origins',
  'spec.sourceNameRequired': 'required in a system that is not in origins',
  'spec.fieldPathEmptySegment': 'invalid path "{path}" (empty segment)',
  'spec.fieldPathMissingBracket': 'invalid path "{path}" (missing "]")',
  'spec.fieldPathBadIndex': 'invalid path "{path}" (invalid index: [{index}])',
  'spec.fieldPathBadChar': 'invalid path "{path}" (unexpected character: {char})',
  'spec.fieldPathWildcard':
    'invalid path "{path}" ("[*]" is only valid in roots[].path of an origin)',
  'spec.ignoreRepeated': '"{prop}" repeated',
  // Field templates, calls and formats (formatVersion 16, `specSignature.ts`)
  'spec.formatNeedsPlaceholder': 'the template must contain {placeholder}',
  'spec.mustBeNonEmptyText': 'must be non-empty text',
  'spec.mustBeTrue': 'must be true',
  'spec.callNotDeclared': '"{call}" is not in calls',
  'spec.exampleSystemUndeclared': 'system "{system}" is not declared in origins',
  'spec.fontRepeated': 'font "{family}" (weight {weight}, {style}) repeated',
  'spec.fontRepeatedNoWeight': 'font "{family}" (no weight, {style}) repeated',
  'spec.platformUndeclared': 'platform "{id}" is not declared in platforms',
  'spec.codeNeedsPlatforms': 'only allowed in specializations that declare platforms',
  'spec.typeIdRepeated': 'id "{id}" repeated in the specialization',
  // Migrations
  'spec.migrationFromRepeated': 'there is already a migration from version {from}',
  'spec.migrationToGreater': 'must be greater than "from" ({from})',
  'spec.migrationToMax': 'cannot exceed "version" ({version})',
  'spec.migrationColumnNotEnum': '"{key}" must be an enum column of the table',
  'spec.fieldRefTooDeep': '"{ref}" is deeper than {max} levels of tables and objects',
  'spec.fieldRefEmptyPart':
    '"{ref}" has an empty part; use "field" or a dotted path such as "table.column" or "object.field"',
  'spec.roleNotOfType': '"{role}" is not a role of the type "{typeId}"',
  'spec.roleStillExists':
    'role "{role}" still exists in the type "{typeId}" in this version',
  'spec.typeNotInVersion': 'type "{typeId}" does not exist in this version',
  'spec.typeNoRoles': 'the type "{typeId}" has no roles (childRoles) in this version',
  'spec.typeStillExists': 'type "{typeId}" still exists in this version',
  'spec.notFieldOfType': '"{key}" is not a field of the type "{typeId}"',
  'spec.notContainerOfType':
    '"{key}" is neither a table nor an object of the type "{typeId}"',
  'spec.notFieldOfObject':
    '"{key}" is not a field of the object "{object}" of the type "{typeId}"',
  'spec.fieldStillExistsInObject':
    'field "{field}" still exists in the object "{object}" of the type "{typeId}" in this version',
  'spec.renameFieldAcross':
    '"rename-field" keeps the field in its own object or table: "{from}" and "{to}" must share the path up to the last dot',
  'spec.copyFieldObject':
    'an "object" field cannot be copied; copy its inner fields ("object.field")',
  'spec.notColumnOfTable':
    '"{key}" is not a column of the table "{table}" of the type "{typeId}"',
  'spec.fieldStillExists':
    'field "{key}" still exists in the type "{typeId}" in this version',
  'spec.columnStillExists':
    'column "{column}" still exists in the table "{table}" of the type "{typeId}" in this version',
  // Allowed children, groups, document repositories and owner
  'spec.layerNotFound': 'layer "{layer}" does not exist in the specialization',
  'spec.layerIsOwn':
    'layer "{layer}" is the type\'s own layer; children must be in another layer',
  'spec.groupNotInLayer': 'group "{group}" does not exist in the layer "{layer}"',
  'spec.typeNotFound': 'type "{typeId}" does not exist in the specialization',
  'spec.typeSameLayer':
    'type "{typeId}" is in the same layer; children must be in another layer',
  'spec.docRepoUndeclared': 'repository "{repo}" is not declared in docRepos',
  'spec.ownerNoneLists':
    '"{typeId}" requires an owner, but no type lists it in allowedChildren',
  'spec.ownerOnlySelf':
    '"{typeId}" requires an owner, but no other type accepts it as a child (only itself lists it in allowedChildren)',
  // Tokens and icons
  'spec.tokensShape': 'must be an object with modes and values',
  'spec.tokenKeyUnknown': 'unknown key: {key}',
  'spec.tokenKeyDtcg':
    'unknown key: {key}; this looks like a DTCG document: convert it with plan_tokens_import',
  'spec.tokenModesEmpty': 'must be a list with at least one mode',
  'spec.tokenModeInvalid': 'invalid mode; use [a-z0-9][a-z0-9-]*',
  'spec.tokenModeRepeated': 'mode "{mode}" repeated',
  'spec.tokenNameInvalid': 'invalid name; use [a-z0-9][a-z0-9-]*',
  'spec.tokenValueShape': 'must be text, a number or one value per mode',
  'spec.tokenModeMissing': 'missing the mode {modes}',
  'spec.tokenModeExtra': 'mode not declared in modes: {modes}',
  'spec.tokenModeValueShape': 'each mode must have text or a number',
  'spec.tokenModesSameType':
    'the modes of a token must have the same type (text or number)',
  'spec.tokenModesAndAxes': 'use modes or axes, not both',
  'spec.tokenAxisUndeclared': 'the axis "{axis}" is not declared',
  'spec.tokenAxisReused': 'the axis "{axis}" is already used by an enclosing value',
  'spec.tokenBranchKinds': 'the branches of a value must have the same kind',
  'spec.tokenBranchFields': 'the branches of a composite must have the same fields',
  'spec.tokenAliasMissing':
    'the token "{name}" does not exist in the specialization tokens',
  'spec.tokenCycle': 'token cycle: {chain}',
  'spec.tokenAliasComposite':
    'the token "{name}" is a composite; read one field ({name}.<field>)',
  'spec.tokenAliasNoField': 'the token "{name}" has no field "{field}"',
  'spec.tokenAlphaOnlyColor': 'alpha is only valid on a color $token',
  'spec.tokenOverOnlyColor': 'over is only valid in a color $token',
  'spec.tokenAlphaInvalid': 'alpha must be a number from 0 to 1 or a number $token',
  'spec.tokenOverInvalid': 'over must be a color or the name of a color token',
  'spec.tokenFieldInvalid': 'invalid field name; use [a-z][a-zA-Z0-9]*',
  'spec.tokenCompositeEmpty': 'a composite needs at least one field',
  'spec.tokenCompositeNested': 'a composite cannot contain another composite',
  'spec.tokenValueForm':
    'must be text, a number, an alias, a composite or a per-axis value',
  'spec.tokenGroupInvalid': 'invalid group; use [a-z0-9][a-z0-9-]*',
  'spec.tokenWrapperNested': 'a $value wrapper is only allowed on a whole token',
  'spec.iconsPathShape': 'must be the path of a .json file in the package',
  // zod's default texts (translation; the `message` follows zod's, in English)
  'spec.zod.invalid_type': 'Invalid input: expected {expected}, received {received}',
  'spec.zod.unrecognized_keys': 'Unrecognized keys: {keys}',
  'spec.zod.too_small': 'Too small: the minimum is {minimum}',
  'spec.zod.too_big': 'Too big: the maximum is {maximum}',
  'spec.zod.invalid_value': 'Invalid value: expected one of {values}',
  'spec.zod.invalid_format': 'Invalid text format',
  // The design section and the topics of a library document (`formatVersion` 29)
  'spec.designKeyUnknown': 'unknown key: {key}',
  'spec.designShape': 'invalid value; use {expected}',
  'spec.designListMin': 'needs at least {min} items',
  'spec.designGroupEmpty': 'the token group "{group}" has no token',
  'spec.designGroupNotNumber':
    'the token "{name}" of the group "{group}" is not a number',
  'spec.designGroupNotRole':
    'the token "{name}" of the group "{group}" is not a type role (a composite with a number size, or a number)',
  'spec.tokenColorNotNumber':
    'the token "{name}" is a color, but a number is expected here',
  'spec.tokenFamilyNotNumber':
    'the token "{name}" is a font family, but a number is expected here',
  'spec.tokenCompositeNotNumber':
    'the token "{name}" is a composite, but a number is expected here',
  'spec.designNotRole':
    'the token "{name}" is not a type role (a composite with a number size, or a number)',
  'spec.designMustBeNonNegative': 'must be a number of 0 or more',
  'spec.designClassSetUndeclared': 'the container class set "{set}" is not declared',
  'spec.designClassUndeclared': 'the set "{set}" has no class "{class}"',
  'spec.designTypeMissing': 'the type "{type}" does not exist',
  'spec.designFieldNotEnum': 'the type "{type}" has no enum field "{key}"',
  'spec.designOptionMissing': 'the field "{key}" has no option "{option}"',
  'spec.designRuleIdInvalid': 'invalid rule id; use lib.[a-z0-9][a-z0-9-]*',
  'spec.designTopicUnknown': 'unknown topic "{topic}"',
  'spec.designTopicRepeated': 'topic "{topic}" repeated',
  'spec.designRuleChanged': 'the rule "{id}" is already changed by another entry',
  'spec.designChangeNeeds': 'a change needs off, params or check',
  'spec.designOffExcludes': 'off excludes params and check',
  'spec.designMustBeFalse': 'must be false',
  'spec.designTextMax': 'at most {max} characters',
  'spec.usageAliasesShape': 'must be a list of texts',
  'spec.usageLevelShape': 'must be a list of options of the field',
  'spec.usageAliasesMax': 'at most {max} aliases',
  'spec.usageAliasRepeated': 'alias "{alias}" repeated',
  'spec.patternsShape': 'must be a list of patterns',
  'spec.catalogSectionsShape': 'must be a list of section ids',
  'spec.catalogSectionInvalid': 'section "{id}" is invalid; use {list} or {last}',
  'spec.catalogSectionRepeated': 'section "{id}" repeated',
  'spec.catalogHeaderShape': 'must be a list of header parts',
  'spec.catalogHeaderPartInvalid': 'header part "{id}" is invalid; use {list} or {last}',
  'spec.catalogHeaderPartRepeated': 'header part "{id}" repeated',
  'spec.patternsMax': 'at most {max} patterns',
  'spec.patternFileRepeated': 'file "{path}" is already the file of the pattern "{id}"',
  'spec.usageEmphasisShape':
    'must be "high", "medium" or "low", or an object with "field"',
  'spec.usageEmphasisNeedsLevel': 'an emphasis by field needs high, medium or low',
  'spec.usageOptionRepeated': 'the option "{option}" is already in "{level}"',
  'spec.usageRelatedMax': 'at most {max} related types',
  'spec.usageRelatedSelf': 'a type cannot be related to itself',
  'spec.appearanceOnRef': 'a ref field takes no appearance: it is never part of a style',
  'spec.styleListShape': 'must be a list of styles',
  // `arrows` on a type (`formatVersion` 36; 40 for an arrow type, `start`, `color`, `variants`, the new markers)
  'spec.arrowsShape':
    'must be an object with "line", "start", "end", "color" and/or "variants"',
  'spec.arrowsEmpty':
    'cannot be empty; declare "line", "start", "end", "color" or "variants"',
  'spec.arrowsKeyUnknown': 'unknown key: {key}',
  'spec.arrowsLineInvalid': 'must be "solid" or "dashed"',
  'spec.arrowsMarkerInvalid':
    'must be "none", "arrow", "open-arrow", "hollow-triangle", "diamond", "hollow-diamond" or "dot"',
  'spec.arrowsColorInvalid': 'must be "#RRGGBB" or { "$token": "<name>" }',
  'spec.arrowsVariantsShape':
    'must be an object with "field" (an enum field of the type) and "cases"',
  'spec.arrowsCaseEmpty': 'empty case: declare line, start, end or color',
  // `inlineFormats` at the root (`formatVersion` 40, delivery #4300, phase B1)
  'spec.inlineFormatsShape': 'must be a list of inline formats',
  'spec.inlineKeyUnknown': 'unknown key: {key}',
  'spec.inlineIdInvalid':
    'must be lowercase letters, digits and hyphens, starting with a letter or a digit',
  'spec.inlineIdRepeated': 'inline format "{id}" repeated',
  'spec.inlineDelimiters':
    'must be two distinct single characters, not letters, digits, "/", "=", quotes or whitespace',
  'spec.inlineTagName':
    'tag names are lowercase letters, digits, "_" and "-", starting with a letter',
  'spec.inlineIconAlone': 'icon goes alone in a tag',
  'spec.inlineNotAvailable': 'not available in an inline format: {name}',
  'spec.styleNameRepeated': 'the style "{name}" is repeated',
  'spec.styleRefValue': 'a "ref" field takes no value in a style',
  'spec.designSeverity': 'must be "must" or "should"',
  'spec.zod.invalid_union': 'Invalid input: matches none of the accepted shapes',
  'spec.zod.invalid_key': 'Invalid key',
  'spec.zod.invalid_element': 'Invalid item',
  'spec.zod.not_multiple_of': 'Invalid number: must be a multiple of {divisor}',
} as const;
