// pt-BR text of the model message templates (`src/model/messages/`), keyed `model.<code>`. The model
// catalogs hold the English text (what the MCP and the model tests read); this table is the pt-BR
// side of the same codes and carries the same {parameters}.

import type { ModelMessageTemplateCode } from '../model/messages';

export const templatePtBR: {
  readonly [C in ModelMessageTemplateCode as `model.${C}`]: string;
} = {
  'model.library.notReferenced': 'arquivo não referenciado pela especialização',
  'model.library.emptyDoc': 'documento vazio',
  'model.library.mdFrontUnclosed': 'linha {line}: o front matter não foi fechado com ---',
  'model.library.mdFrontKey':
    'linha {line}: chave de front matter desconhecida "{key}"; use tags, status ou updated',
  'model.library.mdFrontTags':
    'linha {line}: no máximo {max} tags de até {length} caracteres',
  'model.library.mdFrontLength': 'linha {line}: no máximo {length} caracteres',
  'model.library.mdFrontTagsList':
    'linha {line}: uma lista de tags não é lida; escreva as tags como tags: [a, b] ou tags: a, b',
  'model.library.mdCallout':
    'linha {line}: callout desconhecido "{kind}"; use NOTE, TIP, IMPORTANT, WARNING, CAUTION, DO ou DONT',
  'model.library.mdCalloutSpace':
    'linha {line}: ponha um espaço depois de "{kind}"; sem ele a citação aparece como texto simples',
  'model.library.mdFactsLine':
    'linha {line}: uma linha de facts precisa de rótulo | valor | dica (a dica é opcional); o bloco aparece como código',
  'model.library.mdFactsMax':
    'linha {line}: no máximo {max} facts; o bloco aparece como código',
  'model.library.mdMore': '… e mais {count}',
  'model.library.fileNotFound': 'arquivo não encontrado: {path}',
  'model.library.notRead': 'o conteúdo do arquivo não foi lido (esperava o texto)',
  'model.library.pluginTooLarge': 'o plugin é maior que {max} bytes ({size} bytes)',
  'model.library.invalidJson': 'JSON inválido: {detail}',
  'model.library.specFileNotFound': 'arquivo da especialização não encontrado: {path}',
  'model.library.specNotFound':
    'nenhuma especialização encontrada: o pacote precisa de um arquivo .json com "format": "mapping-spec"',
  'model.library.specAmbiguous':
    'há {count} especializações no pacote ({files}): indique qual validar',
  'model.library.paramOutsideSignature': 'parâmetro fora da ficha: "{name}"',
  'model.library.ignoreOutsideSignature': 'nome de ignore fora da ficha: "{name}"',
  'model.library.slotNotInComponent': 'slot não existe no componente: {id}',
  'model.library.slotParameterRepeated':
    'dois slots mapeiam para o mesmo parâmetro "{parameter}": {first} e {second}',
  'model.library.componentNoSlotIds': 'slots: o componente não tem slot com id',
  'model.library.signatureNotRead': 'arquivo não pôde ser lido: {path}',
  'model.library.signatureInvalid': '{reason}',
  'model.library.signatureNotCode': 'a ficha do code precisa ser de código',
  'model.library.signatureNotDesign':
    'a ficha precisa ser de design do sistema "{system}"',
  'model.library.signaturePlatformMismatch':
    'a ficha é da plataforma "{found}", mas o code é da plataforma "{expected}"',
  'model.library.signatureSymbolMismatch':
    'o símbolo da ficha ("{found}") difere do symbol do code ("{expected}")',
  'model.library.signaturePathMismatch':
    'o arquivo da ficha ("{found}") difere do path do code ("{expected}")',
  'model.library.componentAlreadyUsed':
    'o arquivo {path} já é o componente do tipo "{typeId}"',
  'model.library.noSlot': 'o componente {path} não tem slot',
  'model.library.slotMismatch':
    'o slot do componente {path} é "{slot}", não "{expected}"',
  'model.library.fieldUndeclared':
    'o desenho usa o campo "{key}", que o tipo "{typeId}" não declara',
  'model.library.containerFieldUnknown': 'campo não existe: $container.{name}',
  'model.library.fieldUnused':
    'o campo "{key}" do tipo "{typeId}" não é usado pelo desenho do componente {path}',
  'model.library.codeOnlyDrawn':
    'o campo "{key}" do tipo "{typeId}" está marcado como codeOnly, mas o desenho do componente {path} o usa',
  'model.library.previewNoField': 'o tipo "{typeId}" não tem o campo "{key}"',
  'model.library.previewNotTable':
    '"{key}" não é uma table do tipo "{typeId}"; o preview dele deve ser um valor simples',
  'model.library.inheritNoField': 'o tipo "{typeId}" não tem o campo "{key}"',
  'model.library.inheritNotOffered':
    'nenhum frame ou nó component da biblioteca oferece "{name}"',
  'model.library.inheritFieldKind':
    'o campo "{key}" é uma tabela ou referência e não pode herdar',
  'model.library.previewTableNotList':
    '"{key}" é uma table do tipo "{typeId}"; o preview dele deve ser uma lista de linhas',
  'model.library.previewColumnUnknown':
    '"{column}" não é coluna da table "{key}" do tipo "{typeId}"',
  'model.library.previewObjectNotObject':
    '"{key}" é um campo object do tipo "{typeId}"; o preview deve ser um objeto',
  'model.library.previewObjectKeyUnknown':
    '"{name}" não é campo do objeto "{key}" do tipo "{typeId}"',
  'model.library.fieldPathUnknown':
    'o desenho lê "{path}", que não é campo do tipo "{typeId}"',
  'model.library.repeatNotTable':
    'o repeat repete as linhas de "{key}", que é um campo {fieldType} do tipo "{typeId}", não uma table',
  'model.library.polylineNotTable':
    'o polyline desenha as linhas de "{key}", que é um campo {fieldType} do tipo "{typeId}", não uma table',
  'model.library.sumNotTable':
    'o $sum soma as linhas de "{key}", que é um campo {fieldType} do tipo "{typeId}", não uma table',
  'model.library.joinNotTable':
    'o $join junta as linhas de "{key}", que é um campo {fieldType} do tipo "{typeId}", não uma table',
  'model.library.repeatRowUnknownColumn':
    'o desenho da linha usa "{name}", que não é coluna da table "{key}" nem campo do tipo "{typeId}"',
  'model.library.repeatRowUnknown':
    'o desenho da linha usa "{name}", que o tipo "{typeId}" não declara',
  'model.library.rowsNotTable':
    '$rows conta as linhas de "{key}", que é um campo {fieldType} do tipo "{typeId}", não uma table',
  'model.library.imageColumnNotString':
    'o src da imagem lê a coluna "{key}" da table "{table}" do tipo "{typeId}", que é {fieldType}, não string',
  'model.library.imageFieldNotString':
    'o src da imagem lê "{key}", que é um campo {fieldType} do tipo "{typeId}", não string',
  'model.library.fontMissing':
    'arquivo da fonte "{family}" não encontrado: {path}; o desenho usa a fonte do sistema',
  'model.library.imageBadFormat': 'a imagem não é PNG, JPEG nem WebP: {path}',
  'model.library.imageTooHeavy': 'imagem maior que 1 MB: {path}',
  'model.library.imageTooWide': 'imagem maior que 2048 px: {path} ({width}×{height})',
  'model.library.imagesTooHeavy': 'as imagens do pacote passam de 8 MB',
  'model.library.imageValueMissing': 'imagem do pacote não encontrada: {path}',
  'model.library.scrimMissing': 'o tipo "{typeId}" não existe na especialização',
  'model.library.tokenMissing':
    'o token "{name}" não existe nos tokens da especialização',
  'model.library.tokenWrongKind.color.number':
    'o token "{name}" é cor, mas aqui se espera número',
  'model.library.tokenWrongKind.color.family':
    'o token "{name}" é cor, mas aqui se espera família de fonte',
  'model.library.tokenWrongKind.number.color':
    'o token "{name}" é número, mas aqui se espera cor',
  'model.library.tokenWrongKind.number.family':
    'o token "{name}" é número, mas aqui se espera família de fonte',
  'model.library.tokenWrongKind.family.color':
    'o token "{name}" é família de fonte, mas aqui se espera cor',
  'model.library.tokenWrongKind.family.number':
    'o token "{name}" é família de fonte, mas aqui se espera número',
  'model.library.tokenIsComposite':
    'o token "{name}" é composto; leia um campo ({name}.<campo>)',
  'model.library.tokenNoField': 'o token "{name}" não tem o campo "{field}"',
  'model.library.tokenNotComposite': 'o token "{name}" não é composto',
  'model.library.tokenFieldNotKey.font':
    'o campo "{field}" do token "{name}" não é uma chave de font',
  'model.library.tokenFieldNotKey.shadow':
    'o campo "{field}" do token "{name}" não é uma chave de shadow',
  'model.library.tokenDeprecated': 'o token "{name}" está obsoleto: {note}',
  'model.library.tokenRemoved': 'o token "{name}" foi removido: {note}',
  'model.library.versionOtherSpec':
    'a versão anterior é da especialização "{previous}", não "{id}"',
  'model.library.versionNotGrown':
    'a versão não cresceu: a anterior é {previous} e esta é {version}',
  'model.library.typeNotInVersion': 'o tipo "{typeId}" não existia na versão {version}',
  'model.library.roleNotInVersion':
    'o papel "{role}" do tipo "{typeId}" não existia na versão {version}',
  'model.library.fieldAlreadyInVersion':
    'o campo "{key}" do tipo "{typeId}" já existe na versão {version}; add-field serve para um campo que entra ou volta (remova-o antes para limpar os valores antigos)',
  'model.library.fieldNotInVersion':
    'o campo "{key}" do tipo "{typeId}" não existia na versão {version}',
  'model.library.optionNotInVersion':
    '"{value}" não era opção do campo "{field}" na versão {version}',
  'model.library.componentNodeTypeMissing':
    'o tipo "{typeId}" não existe na especialização',
  'model.library.componentNodeNoComponent': 'o tipo "{typeId}" não tem componente',
  'model.library.componentNodeSlot':
    'o componente do tipo "{typeId}" tem slot e não pode ser desenhado por um nó component',
  'model.library.componentNodeScreen':
    'o componente do tipo "{typeId}" desenha em pixels de tela e não pode ser desenhado por um nó component',
  'model.library.componentNodeNoField': 'o tipo "{typeId}" não tem o campo "{key}"',
  'model.library.componentNodeRequired': 'campo obrigatório ausente em values: {key}',
  'model.library.componentNodeNotOption': '"{value}" não é opção do campo "{key}"',
  'model.library.componentNodeTable':
    'o campo table "{key}" só aceita { "$field": … } de um campo table',
  'model.library.componentNodeObject':
    'o campo object "{key}" só aceita { "$field": … } de um campo object',
  'model.library.componentNodeRef': 'o campo ref "{key}" não pode ser dado em values',
  'model.library.componentNodeCycle': 'ciclo de componentes: {cycle}',
  'model.library.componentNodeIdOpen':
    'o id de um nó component deve resolver para uma lista conhecida de tipos: um literal, $field de um campo enum, ou $switch/$if com resultados literais',
  'model.library.drawingModeAxis':
    'o eixo "{axis}" não é declarado nos tokens da especialização',
  'model.library.drawingModeEntry': 'o eixo "{axis}" não tem a entrada "{entry}"',
  'model.library.drawingModeOpen':
    'o modo de desenho de um nó component deve resolver para uma lista conhecida de entradas: um literal, $field de um campo enum, ou $switch/$if com resultados literais',
  'model.library.componentNodeNoFieldAny':
    'nenhum tipo que este nó pode desenhar tem o campo "{key}"',
  'model.library.componentNodeRequiredOf':
    'campo obrigatório de "{typeId}" ausente em values: {key}',
  'model.library.patternStatesShape': 'deve ser uma lista de estados',
  'model.library.patternStatesMax': 'no máximo {max} estados',
  'model.library.patternNoAlias': 'um padrão não guarda apelido',
  'model.library.patternOtherSpec': 'um padrão usa só os tipos da própria especialização',
  'model.library.patternRootSlot': 'a raiz de um padrão não tem slot',
  'model.library.patternNoSlot': 'o tipo "{typeId}" não tem o slot "{slot}"',
  'model.library.patternNoSlotForChildren': 'o tipo "{typeId}" não tem slot para filhos',
  'model.library.patternSlotNotAccepted': 'nenhum slot de "{typeId}" aceita "{child}"',
  'model.library.patternSlotFull': 'o slot "{slot}" de "{typeId}" aceita no máximo {max}',
  'model.library.iconMissing':
    'o ícone "{name}" não existe no conjunto de ícones ({path})',
  'model.library.inlineFormatUnknown': 'formato inline desconhecido: {id}',
  'model.library.iconUnverifiable':
    'o ícone "{name}" não pode ser conferido: a especialização não declara icons',
  'model.library.iconOptionMissing':
    'a opção "{option}" do campo "{key}" não está no conjunto de ícones; o desenho cai no reservado',
  'model.library.iconDefaultMissing':
    'o padrão "{name}" do campo de ícone "{key}" não está no conjunto de ícones; o desenho cai no reservado',
  'model.library.iconStyleMissing':
    'o ícone "{name}" do campo "{key}" no estilo "{style}" não está no conjunto de ícones; o desenho cai no reservado',
  'model.library.draw.defaults':
    'tipo "{typeId}", os valores padrão, tamanho inicial {size}: {reason}',
  'model.library.draw.defaultsMode':
    'tipo "{typeId}", os valores padrão, modo {mode}, tamanho inicial {size}: {reason}',
  'model.library.draw.preview':
    'tipo "{typeId}", o preview, tamanho inicial {size}: {reason}',
  'model.library.draw.previewMode':
    'tipo "{typeId}", o preview, modo {mode}, tamanho inicial {size}: {reason}',
  'model.library.draw.example':
    'tipo "{typeId}", o exemplo "{name}", tamanho inicial {size}: {reason}',
  'model.library.draw.exampleMode':
    'tipo "{typeId}", o exemplo "{name}", modo {mode}, tamanho inicial {size}: {reason}',
  'model.library.sizingField':
    'tipo "{typeId}": o {axis} do sizing lê o campo "{key}", que não é um campo numérico; o eixo não pode ser redimensionado',
  'model.library.drawFailed': 'falha ao desenhar: {error}',
  'model.library.buildFailed':
    'não foi possível montar a biblioteca para provar os exemplos de sistema externo: {reason}',
  'model.library.buildFailedUnknown':
    'não foi possível montar a biblioteca para provar os exemplos de sistema externo: motivo desconhecido',
  'model.library.systemExample': 'exemplo "{name}" do sistema "{system}": {reason}',
  'model.library.systemExampleType':
    'exemplo "{name}" do sistema "{system}": o nó corresponde ao tipo "{found}", não a "{typeId}"',
  'model.library.originScreen':
    'tela de exemplo "{name}" do sistema "{system}": {reason}',
  'model.spec.required': 'obrigatório',
  'model.spec.mustBeText': 'deve ser texto',
  'model.spec.mustBeBoolean': 'deve ser true ou false',
  'model.spec.mustBeObject': 'deve ser um objeto',
  'model.spec.notEmpty': 'não pode ser vazio',
  'model.spec.colorInvalid': 'cor inválida; use o formato #RRGGBB',
  'model.spec.backgroundInvalid':
    'fundo inválido; use #RRGGBB ou { "$token": "nome" } com o nome de um token',
  'model.spec.tokenMissing': 'o token "{name}" não existe nos tokens da especialização',
  'model.spec.tokenNumberNotColor': 'o token "{name}" é número, mas aqui se espera cor',
  'model.spec.tokenFamilyNotColor':
    'o token "{name}" é família de fonte, mas aqui se espera cor',
  'model.spec.tokenCompositeNotColor':
    'o token "{name}" é composto, mas aqui se espera cor',
  'model.spec.tagInvalid': 'etiqueta inválida; use [a-z0-9-]+',
  'model.spec.keyInvalid': 'chave inválida; use apenas [A-Za-z0-9_], sem espaços',
  'model.spec.keyReserved': 'chave não pode começar com "_" (reservado)',
  'model.spec.platformIdInvalid': 'id de plataforma inválido; use [a-z0-9-]+',
  'model.spec.fieldTypeInvalid':
    '"{value}" inválido; use "string", "number", "date", "enum", "color", "icon", "table" ou "ref"',
  'model.spec.dateInvalid': 'data inválida; use AAAA-MM-DD',
  'model.spec.dateNonexistent': 'data inexistente',
  'model.spec.packagePathInvalid':
    'caminho inválido: use um caminho relativo à pasta da especialização, com "/", sem "." nem ".." e sem unidade (ex: components/button.json)',
  'model.spec.invalidExtension': 'extensão inválida: esperava {exts}',
  'model.spec.unknownKeys': 'propriedade desconhecida: {keys}',
  'model.spec.typeSourceNeedsIdOrName': 'precisa de "id" ou "name"',
  'model.spec.acceptsAnnotationsEmpty':
    'não pode ser vazio; tire a chave ou liste ao menos um item',
  'model.spec.acceptsNeedsOne':
    'precisa de pelo menos uma etiqueta, "free": true ou "annotations"',
  'model.spec.noticeKindInvalid':
    '"{value}" inválido; use "removed", "deprecated", "diverges" ou "pending"',
  'model.spec.noticeKindShape':
    'deve ser "removed", "deprecated", "diverges" ou "pending"',
  'model.spec.noticeRepeated': 'aviso repetido',
  'model.spec.valueMustBeNumber': 'deve ser número',
  'model.spec.valueMustBeDate': 'deve ser uma data AAAA-MM-DD válida',
  'model.spec.valueMustBeOption': 'deve ser uma das options',
  'model.spec.valueMustBeIcon': 'deve ser um nome de ícone ou <pacote>:<nome>',
  'model.spec.valueNotForTable': 'não existe para table',
  'model.spec.valueNotForRef': 'não existe para ref',
  'model.spec.suggestionsEmpty':
    'não pode ser vazio; tire a chave ou liste ao menos uma sugestão',
  'model.spec.suggestionsMax': 'no máximo {max} sugestões',
  'model.spec.suggestionsBlank': 'sugestões não podem ser vazias',
  'model.spec.suggestionsTrim': 'sugestões não podem ter espaço no começo nem no fim',
  'model.spec.suggestionsRepeated': 'sugestões repetidas',
  'model.spec.suggestionsGroupEmpty': 'nenhum token no grupo "{group}"',
  'model.spec.suggestionsTokenNotText':
    'o token "{name}" do grupo "{group}" não é texto fixo',
  'model.spec.completionRulesShape': 'deve ser uma lista de regras',
  'model.spec.completionRulesMax': 'no máximo {max} regras',
  'model.spec.completionItemsShape':
    'deve ser uma lista de textos ou um objeto de listas',
  'model.spec.completionAfterMax': 'no máximo {max} caracteres',
  'model.spec.completionNeedsGroup':
    'a regra precisa de um grupo de captura para o texto digitado',
  'model.spec.completionPatternUnsupported':
    'não suportado num padrão de completar: {construct}',
  'model.spec.completionPatternInvalid': 'padrão inválido: {reason}',
  'model.spec.completionRepeatMax': 'contagem de repetição acima de 100',
  'model.spec.completionItemsMapNeedsBy': 'um mapa de items precisa de itemsBy',
  'model.spec.completionItemsByNeedsMap': 'itemsBy precisa de um mapa de items',
  'model.spec.completionItemsByUnknown': '"{name}" não é um grupo nomeado de after',
  'model.spec.completionInsertUnknown': 'marcador desconhecido: {placeholder}',
  'model.spec.completionInsertZeroMany': '$0 mais de uma vez',
  'model.spec.completionInsertBreak': 'insert não pode ter quebra de linha',
  'model.spec.columnTypeNotAllowed':
    '"{type}" não é permitido dentro de table; use "string", "number", "date", "enum", "color", "icon" ou "ref"',
  'model.spec.nestingTooDeep':
    'um campo aninha no máximo 4 níveis de tabelas e objetos; o campo do nível mais externo é o nível 1',
  'model.spec.optionsRequired': 'obrigatório e não vazio em enum',
  'model.spec.optionsBlank': 'opções não podem ser vazias',
  'model.spec.optionsRepeated': 'opções repetidas',
  'model.spec.optionsOnlyEnum': 'só é permitido em enum',
  'model.spec.onlyStringField': 'só é permitido em campo ou coluna string',
  'model.spec.onlyPersonField': 'só é permitido em campo person',
  'model.spec.notTypeField': '"{key}" não é um campo do tipo',
  'model.spec.linkedRefNotColumn': '"{key}" não é uma coluna da tabela',
  'model.spec.linkedRefNotRefField': '"{key}" deve ser um campo ref',
  'model.spec.linkedRefNotRefColumn': '"{key}" deve ser uma coluna ref',
  'model.spec.onlyTable': 'só é permitido em table',
  'model.spec.onlyRef': 'só é permitido em ref',
  'model.spec.notAllowedForFieldType': 'não é permitido neste tipo de campo',
  'model.spec.acceptsRequired': 'obrigatório em ref',
  'model.spec.refNoTags': 'ref não pode ter etiquetas',
  'model.spec.valuesOnlyEnum': 'só é permitido em campos enum',
  'model.spec.notInOptions': '"{value}" não está nas options',
  'model.spec.columnNoTags': 'colunas não têm etiquetas; use "tags" na table',
  'model.spec.keyRepeated': 'chave "{key}" repetida',
  'model.spec.columnsRequired': 'obrigatório e não vazio em table',
  'model.spec.objectFieldsRequired': 'obrigatório e não vazio em object',
  'model.spec.objectKeyNotAllowed':
    '"{key}" não é permitido em um objeto; declare-o nos campos internos',
  'model.spec.onlyObject': 'só é permitido em object',
  'model.spec.topLevelFieldOnly': 'só é válido em um campo do nível mais externo',
  'model.spec.visibleWhenUnknownSibling': 'o campo "{key}" não é irmão no mesmo objeto',
  'model.spec.innerNoTags':
    'um campo dentro de uma tabela não tem tags; use "tags" na tabela',
  'model.spec.innerTypeNotAllowed': '"{type}" não é permitido dentro de um objeto',
  'model.spec.linkedRefNotInnerField': '"{key}" não é um campo do objeto',
  'model.spec.tagSetKey':
    'um campo tagSet precisa de um "set" com letras minúsculas, dígitos e hífens ([a-z0-9][a-z0-9-]*), e só um tagSet tem um',
  'model.spec.tagSetTopLevel':
    'um tagSet só é permitido em um campo do nível mais externo',
  'model.spec.customColumnType':
    'uma coluna de tabela com customColumns é texto ou número, não "{type}"',
  'model.spec.requiredNotFixed': 'só uma coluna fixa pode ser obrigatória',
  'model.spec.fixedNeedsCustomColumns':
    'só é permitido em coluna de tabela com customColumns',
  'model.spec.customColumnsNested': 'só é permitido em tabela do nível mais externo',
  'model.spec.rowLabelRequired': 'obrigatório em table com tags',
  'model.spec.rowLabelNotStringColumn': '"{key}" deve ser uma coluna string da tabela',
  'model.spec.codePathInvalid':
    'caminho inválido: use um caminho relativo à raiz do repositório, com "/", sem "." nem ".." e sem unidade (ex: app/src/Main.kt)',
  'model.spec.codeFieldNotEnum': '"{key}" deve ser um campo enum do tipo',
  'model.spec.notInOptionsOf': '"{value}" não está nas options de "{field}"',
  'model.spec.variantsNoCases': 'declare ao menos um caso',
  'model.spec.variantsEmptyCase':
    'caso vazio: declare symbol, path, params, values, rows ou notes',
  'model.spec.exampleValueShape':
    'deve ser texto, número ou null (ou uma lista de linhas num campo table, ou um objeto num campo object)',
  'model.spec.exampleNameRepeated': 'nome "{name}" repetido',
  'model.spec.exampleBothModes':
    'use "values" ou "system" com "file", não os dois modos juntos',
  'model.spec.exampleNoMode': 'precisa de "values" ou de "system" com "file"',
  'model.spec.exampleNeedsValues': 'precisa de "values"',
  'model.spec.requiredWithFile': 'obrigatório com "file"',
  'model.spec.requiredWithSystem': 'obrigatório com "system"',
  'model.spec.exampleRefNoValue': 'campo "ref" não aceita valor em exemplo',
  'model.spec.exampleTableNeedsRows': 'campo "table" aceita só a lista de linhas',
  'model.spec.exampleRowNotObject': 'deve ser um objeto (coluna → valor)',
  'model.spec.exampleNotColumn': '"{key}" não é coluna de "{field}"',
  'model.spec.exampleRefCell': 'coluna "ref" não aceita valor em exemplo',
  'model.spec.exampleObjectNeedsObject':
    'um campo "object" aceita só um objeto (campo → valor)',
  'model.spec.exampleNotInnerField': '"{key}" não é campo de "{field}"',
  'model.spec.appliesToEmpty': 'não pode ser vazio; use "marking", "arrow" ou os dois',
  'model.spec.repeatedValues': 'valores repetidos',
  'model.spec.arrowOnlyNoComponent': 'um tipo só de seta não pode ter component',
  'model.spec.arrowOnlyNoFloating': 'um tipo só de seta não pode ter floating',
  'model.spec.arrowOnlyNoDecorative': 'um tipo só de seta não pode ter decorative',
  'model.spec.decorativeFloating': 'um tipo decorative não pode ser também floating',
  'model.spec.decorativeStructural': 'um tipo decorative não pode ser também structural',
  'model.spec.appliesToInvalid': '"{value}" inválido; use "marking" ou "arrow"',
  'model.spec.appliesToShape': 'deve ser "marking" ou "arrow"',
  'model.spec.groupsEmpty': 'não pode ser vazio; tire a chave ou liste ao menos um grupo',
  'model.spec.groupsList': 'deve ser uma lista de ids de grupo',
  'model.spec.allowedChildShape':
    'deve ser um id de tipo (texto) ou uma cláusula { layer, groups }',
  'model.spec.slotAcceptShape':
    'deve ser um id de tipo (texto) ou uma cláusula { layer, groups, except }',
  'model.spec.exceptEmpty': 'não pode ser vazio; tire a chave ou liste ao menos um tipo',
  'model.spec.exceptList': 'deve ser uma lista de ids de tipo',
  'model.spec.exceptNotInClause': 'o tipo "{typeId}" não é coberto por esta cláusula',
  'model.spec.fieldGroupUnknown':
    'o grupo de campos "{group}" não está declarado em fieldGroups',
  'model.spec.fieldGroupEmpty': 'o grupo de campos "{group}" não tem campo',
  'model.spec.fieldGroupIdInvalid': 'id de grupo de campos inválido; use [a-z0-9-]+',
  'model.spec.topLevelOnly': 'só é válido em um campo, não em uma coluna de table',
  'model.spec.swatchesOnlyColor': 'só é permitido em campo ou coluna color',
  'model.spec.swatchesCount': 'deve listar de 1 a {max} cores',
  'model.spec.swatchesRepeated': '"{value}" está repetido',
  'model.spec.migrationNotCustomColumns':
    'o campo "{key}" do tipo "{typeId}" precisa ser uma tabela com "customColumns" nesta versão',
  'model.spec.migrationNotSections':
    'o campo "{key}" do tipo "{typeId}" precisa ser uma tabela com "sections" nesta versão',
  'model.spec.migrationColumnRepeated': 'a coluna "{key}" já aparece neste passo',
  'model.spec.migrationFieldTopLevel':
    '"{key}" não é um campo do nível mais externo: custom-columns e section-rows só valem em uma tabela do nível mais externo',
  'model.spec.notAColor': '"{value}" não é uma cor #RRGGBB',
  'model.spec.visibleWhenUnknownField': 'o campo "{key}" não existe no tipo',
  'model.spec.visibleWhenSelf':
    'o visibleWhen de um campo não pode citar o próprio campo',
  'model.spec.visibleWhenOwnGroup':
    'o visibleWhen de um grupo não pode citar um campo do grupo: {key}',
  'model.spec.visibleWhenFieldType':
    'visibleWhen só cita campos enum, string ou number: "{key}" é {type}',
  'model.spec.visibleWhenInnerKey':
    '"{key}" não é permitido no visibleWhen de um campo interno de um object',
  'model.spec.visibleWhenAnyList': '"$any" deve ser uma lista de uma ou mais condições',
  'model.spec.visibleWhenAnyNested': '"$any" não pode ficar dentro de outro "$any"',
  'model.spec.visibleWhenStyleBoolean': '"$style" deve ser true ou false',
  'model.spec.visibleWhenRequired':
    'um campo obrigatório não pode ficar oculto: tire required ou visibleWhen',
  'model.spec.docShape': 'deve ser texto (arquivo do pacote) ou um objeto { repo, path }',
  'model.spec.docPathInvalid':
    'caminho inválido: use um caminho relativo à raiz do repositório, com "/", sem "." nem ".." e sem unidade (ex: components/button.md)',
  'model.spec.docAnchor': 'não pode ter "#" (âncora)',
  'model.spec.childRolesLabelNeedsRoles': 'só é permitido com childRoles',
  'model.spec.childRolesNeedsChildren': 'só é permitido em tipo com allowedChildren',
  'model.spec.childRolesEmpty':
    'não pode ser vazio; tire a chave ou declare ao menos um papel',
  'model.spec.idRepeated': 'id "{id}" repetido',
  'model.spec.groupRepeated': 'grupo "{group}" repetido',
  'model.spec.slotIdInvalid': 'id de slot inválido; use [a-z][a-zA-Z0-9_-]*',
  'model.spec.accessibilityRoleInvalid': 'role "{value}" inválido; use {roles}',
  'model.spec.accessibilityVariantEmptyCase': 'caso vazio: declare role ou label',
  'model.spec.accessibilityTouchNeedsRole':
    'touchTarget: só é válido com um role interativo',
  'model.spec.accessibilityLabelFieldMissing': 'label: o campo não existe: {key}',
  'model.spec.accessibilityLabelFieldType':
    'label: o campo {key} deve ser string ou enum',
  'model.spec.accessibilityLabelOtherTable':
    'label: {key} pertence a outra tabela; use colunas de {table}',
  'model.spec.accessibilityPartWhenInvalid':
    'when: "{when}" não é campo nem tabela do tipo',
  'model.spec.accessibilityPartColumnMissing':
    'when: a tabela {table} não tem a coluna {column}',
  'model.spec.accessibilityPartNoTouch': 'uma parte não tem área de toque',
  'model.spec.touchSpacingNeedsVisual': 'spacing: só é válido com mode "visual"',
  'model.spec.touchSpacingNeedsSquare': 'spacing: exige width igual a height',
  'model.spec.accessibilityLabelFieldsEmpty':
    'não pode ser vazio; liste ao menos um campo',
  'model.spec.structuralNoComponent':
    'um tipo estrutural não desenha: não pode ter component',
  'model.spec.labelFieldNotString': '"{key}" deve ser um campo string do tipo',
  'model.spec.urlInvalid': 'deve começar com http:// ou https://, sem espaços',
  'model.spec.urlTemplateNeedsPath': 'deve conter {path}',
  'model.spec.repoIdInvalid': 'id de repositório inválido; use [a-z0-9-]+',
  'model.spec.documentIdInvalid': 'id de documento inválido; use [a-z0-9-]+',
  'model.spec.mustBeNumber': 'deve ser um número',
  'model.spec.mustBeInteger': 'deve ser inteiro',
  'model.spec.minOne': 'deve ser >= 1',
  'model.spec.containerSideMax': 'deve ser <= {max}',
  'model.spec.containerIdInvalid': 'id de container inválido; use [a-z0-9-]+',
  'model.spec.fontWeightInvalid':
    'peso inválido; use um inteiro de {min} a {max} ou uma faixa "100 900" (o primeiro menor que o segundo)',
  'model.spec.fontStyleInvalid': 'estilo inválido; use "normal" ou "italic"',
  'model.spec.mustBeTextOrNumber': 'deve ser texto ou número',
  'model.spec.migrationModeRemoveType': 'use "convert" ou "delete"',
  'model.spec.migrationModeRemoveRole': 'use "clear" ou "unlink"',
  'model.spec.migrationOpInvalid':
    '"op" inválido; use "rename-type", "remove-type", "rename-field", "remove-field", "map-values", "fill-field", "rename-role", "remove-role", "set-role", "copy-field", "add-field", "custom-columns", "section-rows" ou "field-to-marking"',
  'model.spec.notEmptyList': 'não pode ser vazia',
  'model.spec.copyFieldWhenValue': 'deve ser texto, número ou uma lista não vazia deles',
  'model.spec.copyFieldWhenKind':
    'um campo "table", "object" ou "ref" não pode ser testado em "when"',
  'model.spec.copyFieldSame': '"from" e "to" não podem ser o mesmo campo',
  'model.spec.copyFieldMixed':
    '"from" e "to" devem estar no mesmo escopo de linha: nenhum dentro de tabela, ou ambos na mesma tabela',
  'model.spec.copyFieldTable':
    'um campo "table" não pode ser copiado; use uma coluna ("table.column")',
  'model.spec.formatInvalid': 'deve ser "{format}"',
  'model.spec.formatVersionInvalid': 'deve ser {versions} ou {last}',
  'model.spec.onlyFormat': 'só é permitido com formatVersion {version}',
  // Layout por plataforma (`platforms[].layout`, `formatVersion` 45)
  'model.spec.fieldToMarkingValues':
    '"values" só vale para as propriedades "align" e "justify"',
  'model.spec.fieldToMarkingTarget': '"{value}" não é start, center, end nem stretch',
  'model.spec.layoutType':
    'tipo de layout "{key}" desconhecido; use row, column, grid ou none',
  'model.spec.layoutKey':
    'chave de layout "{key}" desconhecida; use weight, align, justify ou span',
  'model.spec.layoutPlaceholder':
    'marcador "{name}" desconhecido; use weight, align, justify, span ou place',
  'model.spec.onlyUpToFormat': 'só é permitido até a formatVersion {version}',
  'model.spec.sourceNeedsNameOrPath': 'obrigatório quando não há path',
  'model.spec.fileFormatsShape': 'deve ser uma lista de formatos de arquivo',
  'model.spec.fileFormatExamplesShape': 'deve ser uma lista de exemplos',
  'model.spec.fileFormatKeyUnknown': 'chave desconhecida: {key}',
  'model.spec.fileFormatIdInvalid': 'id inválido; use [a-z0-9][a-z0-9-]*',
  'model.spec.fileFormatExtensionInvalid':
    'extensão inválida; use [a-z0-9]+ (minúsculas, sem o ponto)',
  'model.spec.fileFormatContractInvalid': 'deve ser 1',
  'model.spec.fileFormatScopeInvalid':
    'escopo inválido; use "project", "container" ou "marking"',
  'model.spec.containerClassSetsShape':
    'deve ser uma lista de conjuntos de classes de contêiner',
  'model.spec.containerClassListShape': 'deve ser uma lista de classes',
  // O `design` e os `topics` de um documento (`formatVersion` 29)
  'model.spec.designKeyUnknown': 'chave desconhecida: {key}',
  'model.spec.designShape': 'valor inválido; use {expected}',
  'model.spec.designListMin': 'precisa de pelo menos {min} itens',
  'model.spec.designGroupEmpty': 'o grupo de tokens "{group}" não tem nenhum token',
  'model.spec.designGroupNotNumber':
    'o token "{name}" do grupo "{group}" não é um número',
  'model.spec.designGroupNotRole':
    'o token "{name}" do grupo "{group}" não é um papel de tipografia (um composto com tamanho numérico, ou um número)',
  'model.spec.tokenColorNotNumber':
    'o token "{name}" é uma cor, mas aqui se espera um número',
  'model.spec.tokenFamilyNotNumber':
    'o token "{name}" é uma família de fonte, mas aqui se espera um número',
  'model.spec.tokenCompositeNotNumber':
    'o token "{name}" é um composto, mas aqui se espera um número',
  'model.spec.designNotRole':
    'o token "{name}" não é um papel de tipografia (um composto com tamanho numérico, ou um número)',
  'model.spec.designMustBeNonNegative': 'deve ser um número de 0 ou mais',
  'model.spec.designClassSetUndeclared':
    'o conjunto de classes de contêiner "{set}" não está declarado',
  'model.spec.designClassUndeclared': 'o conjunto "{set}" não tem a classe "{class}"',
  'model.spec.designTypeMissing': 'o tipo "{type}" não existe',
  'model.spec.designFieldNotEnum': 'o tipo "{type}" não tem um campo enum "{key}"',
  'model.spec.designOptionMissing': 'o campo "{key}" não tem a opção "{option}"',
  'model.spec.designRuleIdInvalid': 'id de regra inválido; use lib.[a-z0-9][a-z0-9-]*',
  'model.spec.designTopicUnknown': 'tópico desconhecido "{topic}"',
  'model.spec.designTopicRepeated': 'tópico "{topic}" repetido',
  'model.spec.designRuleChanged': 'a regra "{id}" já é alterada por outra entrada',
  'model.spec.designChangeNeeds': 'uma alteração precisa de off, params ou check',
  'model.spec.designOffExcludes': 'off exclui params e check',
  'model.spec.designMustBeFalse': 'deve ser false',
  'model.spec.designTextMax': 'no máximo {max} caracteres',
  'model.spec.usageAliasesShape': 'deve ser uma lista de textos',
  'model.spec.usageLevelShape': 'deve ser uma lista de opções do campo',
  'model.spec.usageAliasesMax': 'no máximo {max} apelidos',
  'model.spec.usageAliasRepeated': 'o apelido "{alias}" está repetido',
  'model.spec.patternsShape': 'deve ser uma lista de padrões',
  'model.spec.catalogSectionsShape': 'deve ser uma lista de ids de seção',
  'model.spec.catalogSectionInvalid': 'a seção "{id}" é inválida; use {list} ou {last}',
  'model.spec.catalogSectionRepeated': 'a seção "{id}" está repetida',
  'model.spec.catalogHeaderShape': 'deve ser uma lista de partes do cabeçalho',
  'model.spec.catalogHeaderPartInvalid':
    'a parte do cabeçalho "{id}" é inválida; use {list} ou {last}',
  'model.spec.catalogHeaderPartRepeated': 'a parte do cabeçalho "{id}" está repetida',
  'model.spec.patternsMax': 'no máximo {max} padrões',
  'model.spec.patternFileRepeated': 'o arquivo "{path}" já é o arquivo do padrão "{id}"',
  'model.spec.usageEmphasisShape':
    'deve ser "high", "medium" ou "low", ou um objeto com "field"',
  'model.spec.usageEmphasisNeedsLevel':
    'um destaque por campo precisa de high, medium ou low',
  'model.spec.usageOptionRepeated': 'a opção "{option}" já está em "{level}"',
  'model.spec.usageRelatedMax': 'no máximo {max} tipos relacionados',
  'model.spec.usageRelatedSelf': 'um tipo não pode ser relacionado a ele mesmo',
  'model.spec.appearanceOnRef':
    'um campo ref não tem aparência: nunca faz parte de um estilo',
  'model.spec.styleListShape': 'deve ser uma lista de estilos',
  'model.spec.arrowsShape':
    'deve ser um objeto com "line", "start", "end", "color" e/ou "variants"',
  'model.spec.arrowsEmpty':
    'não pode ser vazio; declare "line", "start", "end", "color" ou "variants"',
  'model.spec.arrowsKeyUnknown': 'chave desconhecida: {key}',
  'model.spec.arrowsLineInvalid': 'deve ser "solid" ou "dashed"',
  'model.spec.arrowsMarkerInvalid':
    'deve ser "none", "arrow", "open-arrow", "hollow-triangle", "diamond", "hollow-diamond" ou "dot"',
  'model.spec.arrowsColorInvalid': 'deve ser "#RRGGBB" ou { "$token": "<nome>" }',
  'model.spec.arrowsVariantsShape':
    'deve ser um objeto com "field" (um campo enum do tipo) e "cases"',
  'model.spec.arrowsCaseEmpty': 'caso vazio: declare line, start, end ou color',
  'model.spec.inlineFormatsShape': 'deve ser uma lista de formatos de texto inline',
  'model.spec.inlineKeyUnknown': 'chave desconhecida: {key}',
  'model.spec.inlineIdInvalid':
    'deve ter letras minúsculas, dígitos e hífens, começando por letra ou dígito',
  'model.spec.inlineIdRepeated': 'formato inline "{id}" repetido',
  'model.spec.inlineDelimiters':
    'devem ser dois caracteres únicos e distintos, que não sejam letras, dígitos, "/", "=", aspas nem espaço',
  'model.spec.inlineTagName':
    'nomes de tag têm letras minúsculas, dígitos, "_" e "-", começando por letra',
  'model.spec.inlineIconAlone': 'icon vai sozinho em uma tag',
  'model.spec.inlineNotAvailable': 'não disponível em um formato inline: {name}',
  'model.spec.styleNameRepeated': 'o estilo "{name}" está repetido',
  'model.spec.styleRefValue': 'um campo "ref" não recebe valor em um estilo',
  'model.spec.designSeverity': 'deve ser "must" ou "should"',
  'model.spec.containerClassKeyUnknown': 'chave desconhecida: {key}',
  'model.spec.containerClassIdInvalid': 'id inválido; use [a-z0-9-]+',
  'model.spec.containerClassIdReserved':
    'nome reservado: width e height são lidos por $container.width e $container.height',
  'model.spec.containerClassByInvalid': 'deve ser "width" ou "height"',
  'model.spec.containerClassBelowInvalid': 'deve ser um número maior que 0',
  'model.spec.containerClassBelowRequired':
    'below é obrigatório em todas as classes, menos na última',
  'model.spec.containerClassLastBelow': 'a última classe não tem below',
  'model.spec.containerClassBelowIncrease': 'below deve crescer ao longo da lista',
  'model.spec.containerClassBelowNotComputed': 'below só em um conjunto com by',
  'model.spec.containerClassSetMissing': 'o conjunto "{set}" não existe',
  'model.spec.containerClassSetComputed':
    'o conjunto "{set}" é calculado por {by}: não é escolhido',
  'model.spec.containerClassNotInSet': '"{class}" não é uma classe de "{set}"',
  'model.spec.appliesInNotInContainer':
    'appliesIn só em um tipo que se aplica a marcações em um contêiner',
  'model.spec.sourceOnlyOrigins': 'só é permitido em sistema declarado em origins',
  'model.spec.sourceIgnoreOriginsOrSignature':
    'só é permitido em sistema declarado em origins ou ao lado de signature',
  'model.spec.sourcePathRequired': 'obrigatório em sistema declarado em origins',
  'model.spec.sourceNameRequired': 'obrigatório em sistema que não está em origins',
  'model.spec.fieldPathEmptySegment': 'caminho inválido "{path}" (segmento vazio)',
  'model.spec.fieldPathMissingBracket': 'caminho inválido "{path}" (faltou "]")',
  'model.spec.fieldPathBadIndex':
    'caminho inválido "{path}" (índice inválido: [{index}])',
  'model.spec.fieldPathBadChar':
    'caminho inválido "{path}" (caractere inesperado: {char})',
  'model.spec.fieldPathWildcard':
    'caminho inválido "{path}" ("[*]" só vale em roots[].path de uma origem)',
  'model.spec.ignoreRepeated': '"{prop}" repetido',
  'model.spec.likeNotField': '"{like}" não é um campo de um tipo da especialização',
  'model.spec.formatNeedsPlaceholder': 'o molde precisa conter {placeholder}',
  'model.spec.modelTypeInvalid': '"{value}" inválido; use "number", "string" ou "enum"',
  'model.spec.optionsNotTextList': 'deve ser uma lista de textos não vazios',
  'model.spec.optionsRequiredInEnum': 'obrigatório em enum',
  'model.spec.expandParamsRequired':
    'declare ao menos um parâmetro (nome → tipo na fonte)',
  'model.spec.mustBeNonEmptyText': 'deve ser texto não vazio',
  'model.spec.modelFormRequired':
    'declare uma forma: "like", "type", "expand" ou "ignore"',
  'model.spec.modelFormsConflict': 'use só uma forma: {forms}',
  'model.spec.mustBeTrue': 'deve ser true',
  'model.spec.callNotDeclared': '"{call}" não está em calls',
  'model.spec.exampleSystemUndeclared': 'sistema "{system}" não declarado em origins',
  'model.spec.fontRepeated': 'fonte "{family}" (peso {weight}, {style}) repetida',
  'model.spec.fontRepeatedNoWeight': 'fonte "{family}" (sem peso, {style}) repetida',
  'model.spec.platformUndeclared': 'plataforma "{id}" não declarada em platforms',
  'model.spec.codeNeedsPlatforms':
    'só é permitido em especializações que declaram platforms',
  'model.spec.typeIdRepeated': 'id "{id}" repetido na especialização',
  'model.spec.migrationFromRepeated': 'já existe uma migração a partir da versão {from}',
  'model.spec.migrationToGreater': 'deve ser maior que "from" ({from})',
  'model.spec.migrationToMax': 'não pode passar de "version" ({version})',
  'model.spec.migrationColumnNotEnum': '"{key}" deve ser uma coluna enum da tabela',
  'model.spec.fieldRefTooDeep': '"{ref}" passa de {max} níveis de tabelas e objetos',
  'model.spec.fieldRefEmptyPart':
    '"{ref}" tem uma parte vazia; use "campo" ou um caminho pontuado como "tabela.coluna" ou "objeto.campo"',
  'model.spec.roleNotOfType': '"{role}" não é um papel do tipo "{typeId}"',
  'model.spec.roleStillExists':
    'papel "{role}" ainda existe no tipo "{typeId}" nesta versão',
  'model.spec.typeNotInVersion': 'tipo "{typeId}" não existe nesta versão',
  'model.spec.typeNoRoles': 'o tipo "{typeId}" não tem papéis (childRoles) nesta versão',
  'model.spec.typeStillExists': 'tipo "{typeId}" ainda existe nesta versão',
  'model.spec.notFieldOfType': '"{key}" não é um campo do tipo "{typeId}"',
  'model.spec.notContainerOfType':
    '"{key}" não é nem uma tabela nem um objeto do tipo "{typeId}"',
  'model.spec.notFieldOfObject':
    '"{key}" não é um campo do objeto "{object}" do tipo "{typeId}"',
  'model.spec.fieldStillExistsInObject':
    'campo "{field}" ainda existe no objeto "{object}" do tipo "{typeId}" nesta versão',
  'model.spec.renameFieldAcross':
    '"rename-field" mantém o campo no seu próprio objeto ou tabela: "{from}" e "{to}" devem ter o mesmo caminho até o último ponto',
  'model.spec.copyFieldObject':
    'um campo "object" não pode ser copiado; copie seus campos internos ("object.field")',
  'model.spec.notColumnOfTable':
    '"{key}" não é uma coluna da tabela "{table}" do tipo "{typeId}"',
  'model.spec.fieldStillExists':
    'campo "{key}" ainda existe no tipo "{typeId}" nesta versão',
  'model.spec.columnStillExists':
    'coluna "{column}" ainda existe na tabela "{table}" do tipo "{typeId}" nesta versão',
  'model.spec.layerNotFound': 'camada "{layer}" não existe na especialização',
  'model.spec.layerIsOwn':
    'camada "{layer}" é a do próprio tipo; filhos devem estar em outra camada',
  'model.spec.groupNotInLayer': 'grupo "{group}" não existe na camada "{layer}"',
  'model.spec.typeNotFound': 'tipo "{typeId}" não existe na especialização',
  'model.spec.typeSameLayer':
    'tipo "{typeId}" está na mesma camada; filhos devem estar em outra camada',
  'model.spec.docRepoUndeclared': 'repositório "{repo}" não declarado em docRepos',
  'model.spec.ownerNoneLists':
    '"{typeId}" exige dono, mas nenhum tipo o lista em allowedChildren',
  'model.spec.ownerOnlySelf':
    '"{typeId}" exige dono, mas nenhum outro tipo o aceita como filho (só ele mesmo o lista em allowedChildren)',
  'model.spec.tokensShape': 'deve ser um objeto com modes e values',
  'model.spec.tokenKeyUnknown': 'chave desconhecida: {key}',
  'model.spec.tokenKeyDtcg':
    'chave desconhecida: {key}; isto parece um documento DTCG: converta com plan_tokens_import',
  'model.spec.tokenModesEmpty': 'deve ser uma lista com ao menos um modo',
  'model.spec.tokenModeInvalid': 'modo inválido; use [a-z0-9][a-z0-9-]*',
  'model.spec.tokenModeRepeated': 'modo "{mode}" repetido',
  'model.spec.tokenNameInvalid': 'nome inválido; use [a-z0-9][a-z0-9-]*',
  'model.spec.tokenValueShape': 'deve ser texto, número ou um valor por modo',
  'model.spec.tokenModeMissing': 'falta o modo {modes}',
  'model.spec.tokenModeExtra': 'modo não declarado em modes: {modes}',
  'model.spec.tokenModeValueShape': 'cada modo deve ter texto ou número',
  'model.spec.tokenModesSameType':
    'os modos de um token devem ter o mesmo tipo (texto ou número)',
  'model.spec.tokenModesAndAxes': 'use modes ou axes, não os dois',
  'model.spec.tokenAxisUndeclared': 'o eixo "{axis}" não está declarado',
  'model.spec.tokenAxisReused': 'o eixo "{axis}" já é usado por um valor que o contém',
  'model.spec.tokenBranchKinds': 'os ramos de um valor devem ter o mesmo tipo',
  'model.spec.tokenBranchFields': 'os ramos de um composto devem ter os mesmos campos',
  'model.spec.tokenAliasMissing':
    'o token "{name}" não existe nos tokens da especialização',
  'model.spec.tokenCycle': 'ciclo de tokens: {chain}',
  'model.spec.tokenAliasComposite':
    'o token "{name}" é um composto; leia um campo ({name}.<campo>)',
  'model.spec.tokenAliasNoField': 'o token "{name}" não tem o campo "{field}"',
  'model.spec.tokenAlphaOnlyColor': 'alpha só vale em $token de cor',
  'model.spec.tokenOverOnlyColor': 'over só vale em $token de cor',
  'model.spec.tokenAlphaInvalid':
    'alpha deve ser um número de 0 a 1 ou um $token de número',
  'model.spec.tokenOverInvalid': 'over deve ser uma cor ou o nome de um token de cor',
  'model.spec.tokenFieldInvalid': 'nome de campo inválido; use [a-z][a-zA-Z0-9]*',
  'model.spec.tokenCompositeEmpty': 'um composto precisa de ao menos um campo',
  'model.spec.tokenCompositeNested': 'um composto não pode conter outro composto',
  'model.spec.tokenValueForm':
    'deve ser texto, número, um alias, um composto ou um valor por eixo',
  'model.spec.tokenGroupInvalid': 'grupo inválido; use [a-z0-9][a-z0-9-]*',
  'model.spec.tokenWrapperNested': 'o envelope $value só vale num token inteiro',
  'model.spec.iconsPathShape': 'deve ser o caminho de um arquivo .json do pacote',
  'model.spec.zod.invalid_type': 'tipo inválido: esperava {expected}, recebeu {received}',
  'model.spec.zod.unrecognized_keys': 'propriedade desconhecida: {keys}',
  'model.spec.zod.too_small': 'valor pequeno demais: o mínimo é {minimum}',
  'model.spec.zod.too_big': 'valor grande demais: o máximo é {maximum}',
  'model.spec.zod.invalid_value': 'valor inválido: esperava um destes: {values}',
  'model.spec.zod.invalid_format': 'formato de texto inválido',
  'model.spec.zod.invalid_union':
    'valor inválido: não serve para nenhuma das formas aceitas',
  'model.spec.zod.invalid_key': 'chave inválida',
  'model.spec.zod.invalid_element': 'item inválido',
  'model.spec.zod.not_multiple_of': 'número inválido: deve ser múltiplo de {divisor}',
  'model.versions.ignoredField':
    'o campo "{key}" do tipo "{typeId}" é "{removed}", que saiu do formato: foi ignorado (os valores dele não são gravados); remova-o do arquivo',
  'model.versions.manyChildrenIds':
    '{count} tipos listados um a um; uma cláusula { layer, groups } cobre a camada ou os grupos',
  'model.versions.unusedGroup':
    'o grupo "{group}" da camada "{layer}" é declarado, mas nenhum tipo está nele',
  'model.versions.unusedDocRepo':
    'o repositório "{repo}" de docRepos é declarado, mas nenhum `doc` o usa',
  'model.versions.labelWithoutRole':
    'o tipo "{typeId}" declara `label` sem role: não tem efeito até o tipo ter um role diferente de `none`',
  'model.versions.labelWithoutRoleCase':
    'o tipo "{typeId}" declara `label` no caso "{value}" sem role: não tem efeito até o caso ter um role diferente de `none`',
  'model.versions.legacyFormat':
    '"{legacy}" é o nome antigo do formato; use "mapping-spec"',
  'model.versions.typeWithoutCode':
    'o tipo "{typeId}" não tem `code`: nenhuma plataforma diz como criar uma instância dele',
  'model.versions.unusedPlatform':
    'a plataforma "{id}" é declarada, mas nenhum tipo a usa em `code`',
  'model.versions.pathWithoutRepo':
    'a plataforma "{id}" tem tipos com `path` ({count}), mas não declara `repo`: o agente não sabe em que repositório estão esses arquivos; declare `repo` (formatVersion 5)',
  'model.versions.designUnknownRule': 'o guia de design não tem a regra "{id}"',
  'model.versions.designUnknownParam': 'a regra "{id}" não tem o parâmetro "{name}"',
  'model.versions.mentionsCompletion':
    'o @ deste campo abre a lista de pessoas; a regra de completion que casa com @ não é oferecida',
  'model.versions.fieldNew': 'o campo "{key}" do tipo "{typeId}" é novo',
  'model.versions.columnNew':
    'a coluna "{key}" do campo "{table}" do tipo "{typeId}" é nova',
  'model.versions.fieldNewRequired':
    'o campo "{key}" do tipo "{typeId}" é novo e já obrigatório; declare um passo "fill-field" em migrations',
  'model.versions.columnNewRequired':
    'a coluna "{key}" do campo "{table}" do tipo "{typeId}" é nova e já obrigatória; declare um passo "fill-field" em migrations com field "{ref}"',
  'model.versions.fieldTypeChanged':
    'o campo "{key}" do tipo "{typeId}" mudou de tipo ("{from}" para "{to}"); declare um passo "fill-field" em migrations',
  'model.versions.columnTypeChanged':
    'a coluna "{key}" do campo "{table}" do tipo "{typeId}" mudou de tipo ("{from}" para "{to}"); declare um passo "fill-field" em migrations com field "{ref}"',
  'model.versions.fieldBecameRequired':
    'o campo "{key}" do tipo "{typeId}" passou a ser obrigatório; declare um passo "fill-field" em migrations',
  'model.versions.columnBecameRequired':
    'a coluna "{key}" do campo "{table}" do tipo "{typeId}" passou a ser obrigatória; declare um passo "fill-field" em migrations com field "{ref}"',
  'model.versions.fieldOptionAdded':
    'o campo "{key}" do tipo "{typeId}" ganhou a opção "{option}"',
  'model.versions.columnOptionAdded':
    'a coluna "{key}" do campo "{table}" do tipo "{typeId}" ganhou a opção "{option}"',
  'model.versions.fieldRemoved':
    'o campo "{key}" do tipo "{typeId}" foi removido; declare um passo "remove-field" ou "rename-field" em migrations',
  'model.versions.columnRemoved':
    'a coluna "{key}" do campo "{table}" do tipo "{typeId}" foi removida; declare um passo "remove-field" ou "rename-field" em migrations com field "{ref}"',
  'model.versions.fieldOptionRemoved':
    'a opção "{option}" do campo "{key}" do tipo "{typeId}" foi removida; declare um passo "map-values" com "{option}" em values em migrations',
  'model.versions.columnOptionRemoved':
    'a opção "{option}" da coluna "{key}" do campo "{table}" do tipo "{typeId}" foi removida; declare um passo "map-values" com "{option}" em values em migrations com field "{ref}"',
  'model.versions.rolesRequired':
    'o tipo "{typeId}" passou a ter papéis; declare um passo "set-role" em migrations (formatVersion 12)',
  'model.versions.roleAdded': 'o tipo "{typeId}" ganhou o papel "{role}"',
  'model.versions.roleRemoved':
    'o papel "{role}" do tipo "{typeId}" foi removido; declare um passo "rename-role" ou "remove-role" em migrations (formatVersion 12)',
  'model.versions.typeNew': 'o tipo "{typeId}" é novo',
  'model.versions.componentAdded': 'o tipo "{typeId}" ganhou o componente "{component}"',
  'model.versions.componentChanged':
    'o componente do tipo "{typeId}" passou de "{from}" para "{to}"',
  'model.versions.appliesToChanged':
    'o tipo "{typeId}" passou a se aplicar a: {now} (antes: {before}); anotações que deixaram de se aplicar viram pendência',
  'model.versions.docAdded': 'o tipo "{typeId}" ganhou o documento "{doc}"',
  'model.versions.exampleAdded': 'o tipo "{typeId}" ganhou o exemplo "{name}"',
  'model.versions.fontNew': 'a fonte "{family}" é nova',
  'model.versions.typeRemoved':
    'o tipo "{typeId}" foi removido; declare um passo "remove-type" ou "rename-type" em migrations',
  'model.component.unknownKey': 'chave desconhecida: {key}',
  'model.component.unknownKeyUse': 'chave desconhecida: {key}; este formato usa {use}',
  'model.component.unknownKeyUseEither':
    'chave desconhecida: {key}; este formato usa {use} ou {other}',
  'model.component.expectedOneOfUse':
    'esperava um de: {options}; este formato escreve "{value}" como {use}',
  'model.component.expectedLayoutFlowUse':
    'esperava "none", "row", "column" ou "grid"; este formato escreve "{value}" como {use}',
  'model.component.expectedSizeUse':
    'esperava número maior ou igual a 0, "fill", "hug", "min-content", "max-content" ou "<número>%"; este formato escreve "{value}" como {use}',
  'model.component.expectedSizingUse':
    'esperava número maior ou igual a 0, "fill", "hug", "min-content" ou "max-content"; este formato escreve "{value}" como {use}',
  'model.component.expectedBoolean': 'esperava booleano',
  'model.component.expectedNumber': 'esperava número',
  'model.component.expectedNumberOrPercentage':
    'esperava um número ou uma porcentagem ("2%")',
  'model.component.expectedNonNegative': 'esperava número maior ou igual a 0',
  'model.component.expectedUnit': 'esperava número entre 0 e 1',
  'model.component.expectedWeight': 'esperava peso entre 100 e 900',
  'model.component.expectedText': 'esperava texto',
  'model.component.expectedTextOrNumber': 'esperava texto ou número',
  'model.component.expectedColor': 'esperava cor (texto não vazio)',
  'model.component.expectedOneOf': 'esperava um de: {options}',
  'model.component.expectedRadius':
    'esperava número maior ou igual a 0 ou lista de 4 números',
  'model.component.expectedFill': 'esperava cor ou gradiente',
  'model.component.expectedGradientType': 'esperava "linear", "radial" ou "angular"',
  'model.component.expectedGradientCenter': 'esperava dois números de 0 a 1',
  'model.component.expectedStops': 'esperava lista de paradas',
  'model.component.expectedTwoStops': 'esperava ao menos 2 paradas',
  'model.component.expectedObject': 'esperava objeto',
  'model.component.expectedCondition': 'esperava condição (objeto)',
  'model.component.conditionNoOperator': 'condição sem operador ({ops})',
  'model.component.conditionManyOperators': 'condição com mais de um operador: {ops}',
  'model.component.expectedFieldKey': 'esperava chave de campo (texto não vazio)',
  'model.component.expectedFieldValue':
    'esperava lista [campo, valor] com campo texto e valor texto ou número',
  'model.component.expectedConditions': 'esperava lista de condições',
  'model.component.mustBeNumber': 'precisa ser número',
  'model.component.needsOneOperand': 'precisa de 1 operando',
  'model.component.expectedOperands': 'esperava lista de operandos',
  'model.component.needsOperands': 'precisa de {min} operandos',
  'model.component.needsOperandsOrMore': 'precisa de {min} ou mais operandos',
  'model.component.needsOperandsRange': 'precisa de {min} ou {max} operandos',
  'model.component.opOnlyNumber': '{op} só vale onde se espera número',
  'model.component.expectedWidthHeight': 'esperava "width" ou "height"',
  'model.component.tokenOnlyWhere':
    '$token só vale onde se espera cor, número ou família de fonte',
  'model.component.expectedPlainTokenName': 'esperava nome de token ([a-z0-9][a-z0-9-]*)',
  'model.component.expectedTokenName':
    'esperava nome de token ([a-z0-9][a-z0-9-]*) ou nome.campo',
  'model.component.alphaOnlyColor': 'alpha só vale em $token de cor',
  'model.component.exprManyOperators': 'expressão com mais de um operador: {ops}',
  'model.component.required': 'campo obrigatório',
  'model.component.expectedCases': 'esperava objeto de casos',
  'model.component.expectedParts': 'esperava lista de partes',
  'model.component.expectedSize':
    'esperava número maior ou igual a 0, "fill", "hug", "min-content", "max-content" ou "<número>%"',
  'model.component.imageNoHug':
    'o nó image não aceita hug: a arrumação não depende da imagem baixada',
  'model.component.imageNoIntrinsic':
    'o nó image não aceita min-content nem max-content: a arrumação não depende da imagem baixada',
  'model.component.polylineNoHug':
    'o nó polyline não aceita hug: a arrumação não depende dos dados',
  'model.component.polylineNoIntrinsic':
    'o nó polyline não aceita min-content nem max-content: a arrumação não depende dos dados',
  'model.component.notGreaterThan': 'não pode ser maior que {max}',
  'model.component.expectedSides': 'esperava lista de lados',
  'model.component.expectedOneSide': 'esperava ao menos um lado',
  'model.component.repeatedSide': 'lado repetido: {side}',
  'model.component.expectedNumbers': 'esperava lista de números',
  'model.component.sidesOnlyFrameRect': 'só vale em frame e rect (este é {nodeType})',
  'model.component.offsetOnlyShapes':
    'só vale em frame, rect e ellipse (este é {nodeType})',
  'model.component.expectedInteger1': 'esperava inteiro maior ou igual a 1',
  'model.component.expectedTrackCount':
    'esperava inteiro maior ou igual a 1 ou uma lista de trilhas',
  'model.component.expectedTrackItem': 'esperava número ≥ 0, "<n>fr" ou "hug"',
  'model.component.expectedTrackListSize': 'esperava de 1 a 24 trilhas',
  'model.component.expectedPadding':
    'esperava número, lista de 2 ou lista de 4 números (maiores ou iguais a 0)',
  'model.component.expectedGap':
    'esperava número ou lista [vertical, horizontal] de números (maiores ou iguais a 0)',
  'model.component.expectedLayoutFlow': 'esperava "none", "row", "column" ou "grid"',
  'model.component.expectedViewBox': 'esperava [largura, altura] com números positivos',
  'model.component.expectedRunObject': 'esperava objeto (trecho)',
  'model.component.expectedRuns': 'esperava lista não vazia de trechos',
  'model.component.textAndRuns': 'text e runs juntos: use um ou outro',
  'model.component.textAndIcon': 'text e icon juntos: use um ou outro',
  'model.component.baselineShiftInvalid': 'esperava um número ou uma porcentagem ("33%")',
  'model.component.fitSizesRequired': 'obrigatório com fit "shrink"',
  'model.component.fitSizesCount': 'esperava lista de 1 a {max} tamanhos',
  'model.component.fitSizesOrder': 'esperava tamanhos do maior para o menor',
  'model.component.fitSizesAboveSize':
    'o primeiro tamanho deve ser menor que font.size ({size})',
  'model.component.fitWithRuns': 'não combina com runs',
  'model.component.expectedNodeObject': 'esperava objeto (nó)',
  'model.component.nodeTypeUnknown': 'tipo de nó desconhecido: {type} (esperava {types})',
  'model.component.onlyFrameAccepts':
    'só nós do tipo frame aceitam {key} (este é {type})',
  'model.component.notInRepeat': 'não vale em repeat; o desenho é do template ({key})',
  'model.component.expectedNodes': 'esperava lista de nós',
  'model.component.expectedHttps': 'esperava URL https:// absoluta ({reason})',
  'model.component.srcOnlyLiteral':
    'src só aceita texto literal ou { "$field": "<campo>" }',
  'model.component.imageSrcResults':
    'em $switch e $if todo resultado deve ser um caminho de imagem do pacote',
  'model.component.expectedInteger0': 'esperava inteiro maior ou igual a 0',
  'model.component.countOrField': 'use count ou field, não os dois',
  'model.component.repeatTemplateFrame':
    'o template de uma linha deve ser do tipo "frame"',
  'model.component.notAllowedInRepeat': '{type} não é permitido dentro de um repeat',
  'model.component.overOnlyColor': 'over só vale em $token de cor',
  'model.component.expectedTokenOrColor': 'esperava nome de token ou cor',
  'model.component.expectedTokenNameOrColor':
    'esperava nome de token ([a-z0-9][a-z0-9-]*), nome.campo ou cor',
  'model.component.emptyName': 'nome vazio',
  'model.component.providedOnlyColor': '$provided só vale onde se espera cor',
  'model.component.expectedProvidedName':
    'esperava nome da cor oferecida (texto não vazio)',
  'model.component.gapNotWithSides': 'gap não vale com sides',
  'model.component.expectedShadowCount': 'esperava de 1 a {max} sombras',
  'model.component.expectedTrueOrFalse': 'esperava true ou false',
  'model.component.innerShadowNodes':
    'válido apenas em frame, rect, ellipse, path e icon',
  'model.component.gapNodeNotFound': 'nó não encontrado: {name}',
  'model.component.gapNotInRepeat': 'stroke.gap não pode ser usado dentro de um repeat',
  'model.component.gapNotSelf': 'stroke.gap.node não pode citar o próprio nó: {name}',
  'model.component.gapNotInsideRepeat':
    'stroke.gap.node não pode citar um nó dentro de um repeat: {name}',
  'model.component.baselineOnlyRow': 'baseline só vale em row',
  'model.component.baselineNotWithVerticalAlign': 'não combina com verticalAlign',
  'model.component.expectedNodeName': 'esperava nome de um nó text (texto não vazio)',
  'model.component.linesNodeMissing': 'nó text "{name}" não existe',
  'model.component.linesNodeRepeated': 'mais de um nó text "{name}"',
  'model.component.linesInsideRepeat': 'nó text "{name}" está dentro de um repeat',
  'model.component.linesSelf': 'o nó não pode depender das próprias linhas',
  'model.component.sizingNoSize': '$size não vale em sizing',
  'model.component.sizingNoLines': '$lines não vale em sizing',
  'model.component.onlyWithWrap': 'só vale com wrap',
  'model.component.gridTracksExactlyOne':
    'layout: informe exatamente uma entre columns, minColumnWidth, rows e minRowHeight',
  'model.component.expectedGreaterThanZero': 'esperava número maior que 0',
  'model.component.trackOnlyGrid': 'só vale em layout grid',
  'model.component.notInGrid': 'não vale em layout grid',
  'model.component.spanOnlyInGrid': 'span: só vale em filho de layout grid',
  'model.component.anchorStartLeft': 'não combina com left',
  'model.component.anchorEndRight': 'não combina com right',
  'model.component.weightOnlyFill':
    'weight: só vale em filho fill no eixo principal de row ou column',
  'model.component.repeatLayoutConflict':
    'repeat.layout: não combina com direction nem gap',
  'model.component.distributeNotGrid': 'distribute: não vale com layout grid',
  'model.component.repeatLayoutUseKey':
    'repeat.layout: a chave vai dentro de layout ({key})',
  'model.component.repeatLayoutNotNone': 'repeat.layout: use row, column ou grid',
  'model.component.v4Only': 'só é permitido com formatVersion 4',
  'model.component.anchorFieldUnknown': 'campo não existe: {name}',
  'model.component.indexOnlyInRepeat': '$index só vale dentro de um repeat',
  'model.component.joinNested': '$join não pode ser aninhado',
  'model.component.sumNested': '$sum não pode ser aninhado',
  'model.component.sumRangeNeedsRepeat':
    'range "{range}" precisa de um repeat sobre "{field}"',
  'model.component.joinInPolyline': '$join não é permitido dentro de um polyline',
  'model.component.repeatOnlyV2': 'o nó repeat só existe na formatVersion 2',
  'model.component.imageOnlyV3': 'o nó image só existe na formatVersion 3',
  'model.component.expectedVariableName': 'esperava nome de variável ([a-z][a-zA-Z0-9]*)',
  'model.component.variableUndefined': 'variável não definida: {name}',
  'model.component.variableCycle': 'ciclo de variáveis: {cycle}',
  'model.component.variablesTooBig':
    'expansão das variáveis grande demais (mais de {max} nós)',
  'model.component.drawingModeNotObject':
    'drawingMode: esperava objeto de nomes de eixo para entradas',
  'model.component.drawingModeEmpty': 'drawingMode: esperava pelo menos um eixo',
  'model.component.drawingModeAxisInvalid':
    'nome de eixo inválido; use [a-z0-9][a-z0-9-]*',
  'model.component.drawingModeEntryInvalid':
    'nome de entrada inválido; use [a-z0-9][a-z0-9-]*',
  'model.component.drawingModeFrameLiteral':
    'um frame fixa uma entrada literal; escolha a entrada por campo em um nó component',
  'model.component.expectedSizeObject': 'esperava objeto { width, height }',
  'model.component.expectedPositive': 'esperava número positivo',
  'model.component.expectedSizingObject': 'esperava objeto { width?, height? }',
  'model.component.expectedSizing':
    'esperava número maior ou igual a 0, "fill", "hug", "min-content" ou "max-content"',
  'model.component.formatInvalid': 'esperava "mapping-component"',
  'model.component.formatVersionInvalid': 'esperava {versions} ou {last}',
  'model.component.idInvalid': 'esperava texto no padrão ^[a-z0-9][a-z0-9-_]*$',
  'model.component.expectedName': 'esperava texto não vazio',
  'model.component.rootNotFrame': 'a raiz do template deve ser do tipo "frame"',
  'model.component.rootNoRotation': 'não vale na raiz',
  'model.component.expectedPreviewValue':
    'esperava texto, número ou null (ou uma lista de linhas, num campo table)',
  'model.component.expectedRow': 'esperava objeto (uma linha)',
  'model.component.expectedCell': 'esperava texto, número ou null',
  'model.component.fontFamilyInvalid':
    'família de fonte inválida para o CSS ({family}): o texto cai em sans-serif',
  'model.component.textFillIgnored':
    'fill não faz nada num nó text; a cor do texto é color',
  'model.component.colorUnknown':
    'não é uma cor do formato: {value} (use #rrggbb, rgb(), hsl(), transparent ou none)',
  'model.iconsFile.expectedObject': 'esperava um objeto',
  'model.iconsFile.expectedObjectShort': 'esperava objeto',
  'model.iconsFile.expectedViewBox':
    'esperava [largura, altura] com números maiores que 0',
  'model.iconsFile.expectedPaint': 'esperava true, false ou uma cor (texto)',
  'model.iconsFile.expectedOneOf': 'esperava um de: {options}',
  'model.iconsFile.expectedWidth': 'esperava número maior ou igual a 0',
  'model.iconsFile.unknownKey': 'chave desconhecida: {key}',
  'model.iconsFile.expectedPathData': 'esperava os dados do caminho (texto)',
  'model.iconsFile.expectedPaths': 'esperava lista não vazia de caminhos',
  'model.iconsFile.formatInvalid': 'deve ser "{format}"',
  'model.iconsFile.formatVersionInvalid': 'deve ser 1, 2, 3 ou 4',
  'model.iconsFile.v2Only': 'só é permitido com formatVersion 2',
  'model.iconsFile.v3Only': 'só é permitido com formatVersion 3',
  'model.iconsFile.v4Only': 'só é permitido com formatVersion 4',
  'model.iconsFile.angleOrFromTo': 'use angle ou from e to, não os dois',
  'model.iconsFile.expectedAngleOrFromTo': 'esperava angle ou from e to',
  'model.iconsFile.expectedPoint': 'esperava dois números finitos',
  'model.iconsFile.expectedBoolean': 'esperava true ou false',
  'model.iconsFile.required': 'campo obrigatório',
  'model.iconsFile.expectedIcons': 'esperava um objeto com ao menos um ícone',
  'model.iconsFile.nameInvalid': 'nome inválido; use [a-z0-9][a-z0-9-_]*',
  'model.iconsFile.colorUnknown':
    'não é uma cor do formato: {value} (use #rrggbb, rgb(), hsl(), transparent ou none)',
  'model.svgIcon.xmlTooLarge': 'o SVG é maior que {max} KB',
  'model.svgIcon.xmlTooDeep':
    'o SVG tem mais de {max} níveis de aninhamento (linha {line})',
  'model.svgIcon.xmlDoctype':
    'declarações DOCTYPE e ENTITY não são suportadas (linha {line})',
  'model.svgIcon.xmlEntity': 'entidade desconhecida ou inválida {entity} (linha {line})',
  'model.svgIcon.xmlUnclosed': 'tag <{tag}> aberta na linha {line} não foi fechada',
  'model.svgIcon.xmlMismatch':
    'a tag de fechamento </{found}> na linha {line} não corresponde à tag aberta <{expected}>',
  'model.svgIcon.xmlSyntax': 'XML inválido na linha {line}',
  'model.svgIcon.xmlNoRoot': 'o XML não tem elemento raiz',
  'model.svgIcon.notSvg': 'o elemento raiz é <{element}>, não <svg>',
  'model.svgIcon.unsupportedElement': 'sem suporte no SVG: {element}',
  'model.svgIcon.unsupportedAttribute': 'sem suporte no SVG: {element} {attribute}',
  'model.svgIcon.viewBoxOrigin':
    'sem suporte no SVG: viewBox do svg com origem diferente de 0 0 ({value})',
  'model.svgIcon.invalidValue': 'valor inválido no SVG: {element} {attribute}="{value}"',
  'model.svgIcon.radialElliptical':
    'sem suporte no SVG: radialGradient {id} é uma elipse (só um círculo converte)',
  'model.svgIcon.clipShapes': 'sem suporte no SVG: clipPath {id} com mais de uma forma',
  'model.svgIcon.clipNested':
    'sem suporte no SVG: um clip-path dentro de outro clip-path ({id})',
  'model.svgIcon.clipPartial':
    'sem suporte no SVG: o clip-path {id} cobre só parte do ícone',
  'model.svgIcon.noSize': 'o SVG não tem viewBox nem width e height numéricos',
  'model.svgIcon.noShape': 'o SVG não tem nenhuma forma',
  'model.svgIcon.nameInvalid':
    'o nome de ícone "{name}" é inválido; use [a-z0-9][a-z0-9-_]*',
  'model.origins.expectedList': 'esperava uma lista',
  'model.origins.expectedObject': 'esperava um objeto',
  'model.origins.expectedPath': 'esperava um caminho (texto não vazio)',
  'model.origins.wildcardOnlyRoots': '"[*]" só vale em roots[].path',
  'model.origins.expectedMap': 'esperava um objeto (origem → destino)',
  'model.origins.expectedText': 'esperava texto',
  'model.origins.expectedLiteralOrPath': 'esperava um literal ou { path }',
  'model.origins.expectedTextOrNumber': 'esperava texto ou número',
  'model.origins.anchorInvalid': 'âncora inválida: {anchor}; use {anchors}',
  'model.origins.marginNeedsAnchor': 'margin só vale com anchor',
  'model.origins.expectedScrim': 'esperava o id de um tipo (texto não vazio)',
  'model.origins.expectedRoots': 'esperava uma lista com pelo menos uma raiz',
  'model.origins.expectedBooleans': 'esperava { "true": texto, "false": texto }',
  'model.origins.expectedNonEmptyText': 'esperava texto não vazio',
  'model.origins.expectedKind': 'esperava um de: {kinds}',
  'model.origins.expectedNode': 'esperava um objeto com type, props e children',
  'model.origins.requiredKeyName': 'obrigatório (nome da chave, texto não vazio)',
  'model.origins.expectedExampleFile': 'esperava o caminho de um arquivo .json do pacote',
  'model.origins.systemRepeated': 'origem repetida: {system}',
  'model.origins.needsIdOrName': 'precisa de id ou name',
  'model.origins.expectedTextList': 'esperava uma lista de textos',
  'model.origins.needsNameOrPath': 'precisa de name ou path',
  'model.origins.draw.notScalar': '{path}: esperava valor simples',
  'model.origins.draw.optionOutside': '{path}: valor fora das opções de {key}: {value}',
  'model.origins.draw.nodeInvalid': '{path}: nó inválido (esperava objeto)',
  'model.origins.draw.typeMissing': '{path}: tipo ausente',
  'model.origins.draw.typeUnknown': '{path}: tipo externo sem tipo de anotação: {name}',
  'model.origins.draw.expectedObject': '{path}: esperava objeto',
  'model.origins.draw.expectedList': '{path}: esperava lista',
  'model.origins.draw.unknownProp': '{path}: propriedade desconhecida em {name}',
  'model.origins.draw.anchorInvalid':
    '{path}: âncora inválida: {value}; usando top-start',
  'model.origins.draw.marginInvalid': '{path}: esperava número maior ou igual a 0',
  'model.origins.draw.rectInvalid': '{path}: esperava { x, y, width, height } numéricos',
  'model.origins.draw.nodeUntyped': '{path}: nó sem tipo de anotação ({label}); ignorado',
  'model.origins.draw.nodeUntypedBare':
    '{path}: nó sem tipo de anotação (sem type); ignorado',
  'model.origins.error.systemUndeclared':
    'origem não declarada na especialização: {system}',
  'model.origins.error.noOrigins': 'a especialização não declara origens',
  'model.origins.error.onlyMeasured':
    'a especialização só declara origens measured (que não geram tela); passe o system da origem',
  'model.origins.error.widthInvalid': 'largura da tela ausente ou inválida ({source})',
  'model.origins.error.heightInvalid': 'altura da tela ausente ou inválida ({source})',
  'model.origins.error.noResult': 'tradução sem resultado',
  'model.origins.draw.emptyRect': '{path}: retângulo vazio ({width}×{height}); ignorado',
  'model.engine.fieldMissing': 'campo não informado: {key}',
  'model.engine.textZeroWidth': 'texto medido com largura 0: {name}',
  'model.engine.invalidValue': 'valor inválido em {label}: {value}',
  'model.engine.iconStretched': 'ícone esticado: escala diferente nos dois eixos',
  'model.engine.iconUnknown': 'ícone desconhecido: {name}',
  'model.engine.componentUnavailable': 'componente indisponível: {id}',
  'model.engine.inheritedMismatch':
    'valor herdado não cabe no campo "{key}" ({kind}) de "{typeId}": {value}',
  'model.engine.contentTooBig': 'conteúdo maior que a caixa: {name}',
  'model.engine.noSpaceLeft': 'sem espaço para {name}',
  'model.engine.overflowIntended': 'estouro intencional: {name}',
  'model.engine.textTooBig': 'texto maior que a caixa: {name}',
  'model.engine.repeatLimited': 'repeat limitado a {limit} linhas: {name}',
  'model.engine.repeatTotalLimited':
    'repeats limitados a {limit} linhas no total: {name}',
  'model.engine.inlineTagUnknown': 'tag desconhecida: {name}',
  'model.engine.inlineFormatUnknown': 'formato inline desconhecido: {id}',
  'model.engine.markupLimited':
    'markup limitado a {pieces} trechos e {depth} tags abertas: {name}',
  'model.engine.typeNoComponent': '{path}: tipo sem componente: {typeId}',
  'model.engine.childrenIgnored': '{path}: filhos ignorados (componente sem slot)',
  'model.engine.fillInHugUsing': '{path}: fill dentro de hug: usando hug',
  'model.engine.itemSizeFillInHug':
    '{path}: itemSize fill dentro de hug: usando o tamanho do filho',
  'model.engine.slotUnknown': '{path}: slot desconhecido "{slot}": usando o slot padrão',
  'model.engine.slotInvisible': '{path}: slot invisível: filhos ignorados',
  'model.engine.childrenOutsideMaxLines': '{count} filhos fora de maxLines: {name}',
  'model.engine.linesUnstable': '$lines instável: {name}',
  'model.engine.screenTooTall': 'tela: conteúdo maior que a altura da tela',
  'model.engine.approximate': '{reason} (aproximado)',
  'model.engine.inRtl': 'em rtl: {reason}',
  'model.engine.inContainer': 'no container {container}: {reason}',
  // Design audit (stage #3637, decision 4)
  'model.design.spacing-off-scale.horizontalBoth':
    'O espaço horizontal de {gap} unidades não é um degrau da escala de espaçamento; os degraus mais próximos são {below} e {above}.',
  'model.design.spacing-off-scale.horizontalOne':
    'O espaço horizontal de {gap} unidades não é um degrau da escala de espaçamento; os degraus mais próximos são {step}.',
  'model.design.spacing-off-scale.verticalBoth':
    'O espaço vertical de {gap} unidades não é um degrau da escala de espaçamento; os degraus mais próximos são {below} e {above}.',
  'model.design.spacing-off-scale.verticalOne':
    'O espaço vertical de {gap} unidades não é um degrau da escala de espaçamento; os degraus mais próximos são {step}.',
  'model.design.spacing-off-scale.hintPlaced':
    'Mude o espaço para o degrau mais próximo da escala de espaçamento.',
  'model.design.spacing-off-scale.hintSlot':
    'O espaço vem do slot da biblioteca: escolha outro valor se o tipo tiver um campo para isso; senão, cabe ao autor da biblioteca corrigir.',
  'model.design.spacing-inconsistent.horizontalOne':
    'Os espaços horizontais do grupo são {gaps} unidades, e um está um pouco fora do usual, {reference}.',
  'model.design.spacing-inconsistent.horizontalMany':
    'Os espaços horizontais do grupo são {gaps} unidades, e {count} estão um pouco fora do usual, {reference}.',
  'model.design.spacing-inconsistent.verticalOne':
    'Os espaços verticais do grupo são {gaps} unidades, e um está um pouco fora do usual, {reference}.',
  'model.design.spacing-inconsistent.verticalMany':
    'Os espaços verticais do grupo são {gaps} unidades, e {count} estão um pouco fora do usual, {reference}.',
  'model.design.spacing-inconsistent.hint':
    'Deixe todos os espaços do grupo com {reference} unidades, ou separe os grupos por um espaço claramente maior.',
  'model.design.spacing-proximity.horizontal':
    'O espaço horizontal ao redor do grupo ({outside} unidades) é só {ratio} vezes o espaço dentro dele ({inside} unidades), abaixo dos {minRatio} que o guia pede.',
  'model.design.spacing-proximity.vertical':
    'O espaço vertical ao redor do grupo ({outside} unidades) é só {ratio} vezes o espaço dentro dele ({inside} unidades), abaixo dos {minRatio} que o guia pede.',
  'model.design.spacing-proximity.hint':
    'Aumente o espaço entre os grupos ou reduza o espaço dentro do grupo, para que ele se leia como um só.',
  'model.design.edge-crowded.leftContent':
    'O conteúdo está a {distance} unidades da borda esquerda, mais perto que a margem da tela de {margin} unidades.',
  'model.design.edge-crowded.rightContent':
    'O conteúdo está a {distance} unidades da borda direita, mais perto que a margem da tela de {margin} unidades.',
  'model.design.edge-crowded.leftText':
    'O texto "{sample}" está a {distance} unidades da borda esquerda, mais perto que a margem da tela de {margin} unidades.',
  'model.design.edge-crowded.rightText':
    'O texto "{sample}" está a {distance} unidades da borda direita, mais perto que a margem da tela de {margin} unidades.',
  'model.design.edge-crowded.hintContent':
    'Traga o conteúdo para a margem da tela de {margin} unidades, ou deixe-o chegar à borda.',
  'model.design.edge-crowded.hintText':
    'Afaste o texto até a margem da tela de {margin} unidades.',
  'model.design.alignment-near-miss.left':
    'A borda esquerda está em {at}, {offset} unidades fora da linha esquerda em {line} que {aligned} marcações compartilham.',
  'model.design.alignment-near-miss.hintLeft':
    'Mova a borda esquerda para {line} para alinhá-la, ou afaste-a mais para tornar a diferença intencional.',
  'model.design.alignment-near-miss.center':
    'A borda central está em {at}, {offset} unidades fora da linha central em {line} que {aligned} marcações compartilham.',
  'model.design.alignment-near-miss.hintCenter':
    'Mova a borda central para {line} para alinhá-la, ou afaste-a mais para tornar a diferença intencional.',
  'model.design.alignment-near-miss.right':
    'A borda direita está em {at}, {offset} unidades fora da linha direita em {line} que {aligned} marcações compartilham.',
  'model.design.alignment-near-miss.hintRight':
    'Mova a borda direita para {line} para alinhá-la, ou afaste-a mais para tornar a diferença intencional.',
  'model.design.alignment-near-miss.top':
    'A borda superior está em {at}, {offset} unidades fora da linha superior em {line} que {aligned} marcações compartilham.',
  'model.design.alignment-near-miss.hintTop':
    'Mova a borda superior para {line} para alinhá-la, ou afaste-a mais para tornar a diferença intencional.',
  'model.design.alignment-near-miss.middle':
    'A borda do meio está em {at}, {offset} unidades fora da linha do meio em {line} que {aligned} marcações compartilham.',
  'model.design.alignment-near-miss.hintMiddle':
    'Mova a borda do meio para {line} para alinhá-la, ou afaste-a mais para tornar a diferença intencional.',
  'model.design.alignment-near-miss.bottom':
    'A borda inferior está em {at}, {offset} unidades fora da linha inferior em {line} que {aligned} marcações compartilham.',
  'model.design.alignment-near-miss.hintBottom':
    'Mova a borda inferior para {line} para alinhá-la, ou afaste-a mais para tornar a diferença intencional.',
  'model.design.primary-action-count.message':
    'A tela tem {count} ações primárias, mais que as {max} que a regra permite: {actions}.',
  'model.design.primary-action-count.hint':
    'Mantenha uma ação primária e dê às outras menos ênfase (um estilo secundário ou fantasma).',
  'model.design.contrast-low.message':
    'O texto "{sample}" tem contraste de {ratio}:1 ({text} sobre {background}), abaixo dos {min}:1 que a regra pede.',
  'model.design.contrast-low.hint':
    'Escureça o texto ou clareie o fundo até a razão chegar ao mínimo; a regra não cobre controles inativos nem decoração pura, então, se for o caso, diga isso na justificativa.',
  'model.design.text-too-small.message':
    'O texto "{sample}" tem {size} unidades, abaixo das {min} que a regra pede.',
  'model.design.text-too-small.hint':
    'Aumente o texto até o tamanho mínimo, ou use um papel da biblioteca que seja grande o bastante.',
  'model.design.type-scale.count':
    'A tela usa {count} tamanhos de texto ({sizes}), mais que os {max} que a regra permite.',
  'model.design.type-scale.countHint':
    'Use menos tamanhos: ligue cada texto a um papel da escala tipográfica e elimine os tamanhos intermediários.',
  'model.design.type-scale.role':
    'O texto "{sample}" tem {size} unidades, que não é um tamanho dos papéis tipográficos da biblioteca ({sizes}).',
  'model.design.type-scale.roleHint':
    'Use o tamanho de um dos papéis tipográficos da biblioteca para este texto.',
  'model.design.touch-target-small.message':
    'A área de toque tem {width} x {height} unidades, abaixo do mínimo de {minWidth} x {minHeight}.',
  'model.design.touch-target-small.blocked':
    'A área de toque tem {width} x {height} unidades, abaixo do mínimo de {minWidth} x {minHeight}, e um vizinho atrapalha o círculo mínimo ao redor dela.',
  'model.design.touch-target-small.hint':
    'Deixe o controle pelo menos do tamanho do mínimo, ou dê espaço ao redor dele.',
  'model.design.touch-target-overlap.message':
    'A área de toque se sobrepõe à de um vizinho em {width} x {height} unidades.',
  'model.design.touch-target-overlap.hint':
    'Afaste os dois controles para que as áreas de toque não se encontrem.',
  'model.design.overlap.message':
    'O componente se sobrepõe a um irmão em {width} x {height} unidades, mais do que as {max} unidades permitidas.',
  'model.design.overlap.hint':
    'Afaste os dois componentes, ou faça um deles flutuar sobre os outros de propósito.',
  'model.design.contrast-parts-low.border':
    'A borda do controle tem contraste de {ratio}:1 ({color} sobre {background}), abaixo dos {min}:1 que a regra pede.',
  'model.design.contrast-parts-low.fill':
    'O preenchimento do controle tem contraste de {ratio}:1 ({color} sobre {background}), abaixo dos {min}:1 que a regra pede.',
  'model.design.contrast-parts-low.icon':
    'O ícone do controle tem contraste de {ratio}:1 ({color} sobre {background}), abaixo dos {min}:1 que a regra pede.',
  'model.design.contrast-parts-low.hint':
    'Escureça a borda ou o ícone, ou preencha o controle, até a razão contra o que está ao redor chegar ao mínimo; a regra não cobre controles inativos nem decoração pura, então, se for o caso, diga isso na justificativa.',
  'model.design.accessible-label-missing.control':
    'O controle não tem nome acessível: o campo "{key}" está vazio.',
  'model.design.accessible-label-missing.part':
    'A parte "{part}" não tem nome acessível: o campo "{key}" está vazio.',
  'model.design.accessible-label-missing.hint':
    'Preencha o rótulo para que um leitor de tela diga o que o controle faz.',
  'model.design.skip.no-instances':
    'O container não tem nenhuma instância de componente para auditar.',
  'model.design.skip.off': 'A biblioteca "{spec}" desligou a regra "{rule}": {reason}',
  'model.design.skip.not-audited':
    'A biblioteca "{spec}" pediu para não verificar a regra "{rule}": {reason}',
  'model.design.skip.backdrop-unknown.one':
    '{count} texto fica sobre um gradiente, uma imagem ou um modo de mesclagem, então a cor atrás dele é desconhecida e o contraste dele não foi avaliado.',
  'model.design.skip.backdrop-unknown.many':
    '{count} textos ficam sobre um gradiente, uma imagem ou um modo de mesclagem, então a cor atrás deles é desconhecida e o contraste deles não foi avaliado.',
  'model.design.skip.parts-backdrop-unknown.one':
    '{count} controle fica sobre um gradiente, uma imagem ou um modo de mesclagem (ou pinta a borda ou o ícone com um), então o contraste dele contra o que está ao redor não foi avaliado.',
  'model.design.skip.parts-backdrop-unknown.many':
    '{count} controles ficam sobre um gradiente, uma imagem ou um modo de mesclagem (ou pintam a borda ou o ícone com um), então o contraste deles contra o que está ao redor não foi avaliado.',
  'model.design.skip.unknown-input.actions':
    'As ações primárias da biblioteca são desconhecidas: ela não declara {input} e nenhuma pode ser inferida dos seus tipos. Declare {input} na especialização; {tool} com {draft} a escreve.',
  'model.design.skip.unknown-input.roles':
    'Os papéis tipográficos da biblioteca são desconhecidos: ela não declara {input} e não tira tamanhos dos seus tokens, então os tamanhos dos textos não puderam ser comparados com a escala tipográfica. Declare {input} na especialização; {tool} com {draft} a escreve.',
  'model.library.iconSourceValueMissing':
    'o ícone "{name}" para o qual o valor de origem "{from}" do campo "{key}" aponta não está no conjunto de ícones; o desenho cai no reservado',
  'model.library.iconCodeValueMissing':
    'o ícone "{name}" nos valores de código do campo "{key}" na plataforma "{platform}" não está no conjunto de ícones',
  'model.library.iconEnumOptionMissing':
    'a opção antiga "{option}" do campo "{key}", agora um ícone, não está no conjunto de ícones; um valor guardado com ela cai no reservado',
  'model.versions.fieldEnumToIcon':
    'o campo "{key}" do tipo "{typeId}" passou de enum a ícone; os valores guardados continuam como estão',
  'model.versions.columnEnumToIcon':
    'a coluna "{key}" do campo "{table}" do tipo "{typeId}" passou de enum a ícone; os valores guardados continuam como estão',
  'model.spec.rowsNotTable': '"{key}" não é um campo de tabela',
  'model.spec.rowsNotColumn': '"{key}" não é uma coluna de "{table}"',
  'model.spec.rowsOneOf': 'declare exatamente um entre symbol e map',
  'model.spec.rowsValuesNotEnum': '"{key}" deve ser uma coluna enum ou ícone da tabela',
  'model.spec.rowsMapSame':
    'as colunas de chave e de valor de um map devem ser duas colunas diferentes',
  'model.spec.rowsMapOnlySymbol': 'só é permitido com symbol, não com map',
  'model.spec.mapValuesNotIcon': '"{value}" não é um nome de ícone',
  'model.spec.formatHexNotColor': '{placeholder} só vale em um campo de cor',
};
