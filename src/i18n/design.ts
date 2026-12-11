// Texts of the design rules and topics (stage #3637, decision 5): `design.rule.<id>` and `design.topic.<id>`.
// The en-US side is derived from `DESIGN_RULES` and `DESIGN_TOPICS`, so the English is never repeated; the
// pt-BR side is a table, and `tests/i18n/designTexts.test.ts` fails when a rule (a retired one too) or a topic
// has no text there. The `source` words and the labels of the Catalog page live in `catalog.ts`.
import { DESIGN_RULES } from '../model/design/rules';
import { DESIGN_TOPICS, type DesignTopicId } from '../model/design/topics';

export type DesignRuleKey = `design.rule.${string}`;
export type DesignTopicKey = `design.topic.${DesignTopicId}`;
export type DesignTexts = Record<DesignRuleKey | DesignTopicKey, string>;

export const designEnUS: DesignTexts = {
  ...Object.fromEntries(DESIGN_RULES.map((r) => [`design.rule.${r.id}`, r.text])),
  ...Object.fromEntries(DESIGN_TOPICS.map((t) => [`design.topic.${t.id}`, t.name])),
} as DesignTexts;

// portuguese-guard:begin pt-BR part of the bilingual module (decision 2 of #741)
export const designPtBR: DesignTexts = {
  'design.topic.spacing': 'Espaçamento',
  'design.topic.alignment': 'Alinhamento',
  'design.topic.hierarchy': 'Hierarquia',
  'design.topic.typography': 'Tipografia',
  'design.topic.color': 'Cor e contraste',
  'design.topic.layout': 'Layout e densidade',
  'design.topic.components': 'Componentes',
  'design.topic.forms': 'Formulários',
  'design.topic.states': 'Estados',
  'design.topic.navigation': 'Navegação',
  'design.topic.content': 'Conteúdo',
  'design.topic.accessibility': 'Acessibilidade',
  'design.rule.spacing.scale':
    'Todo vão, preenchimento e margem é um valor da escala de espaçamento.',
  'design.rule.spacing.proximity':
    'O espaço dentro de um grupo é menor que o espaço entre grupos, numa razão de pelo menos 1,5.',
  'design.rule.spacing.consistent':
    'Irmãos do mesmo grupo ficam à mesma distância uns dos outros.',
  'design.rule.spacing.screen-margin':
    'O conteúdo mantém a margem de tela da classe do seu contêiner, igual nos dois lados.',
  'design.rule.spacing.padding-contains':
    'O preenchimento de um contêiner é pelo menos o vão entre seus filhos.',
  'design.rule.spacing.edge-clearance':
    'Texto e controles nunca encostam na borda da superfície que os contém.',
  'design.rule.spacing.vertical-rhythm':
    'Uma tela separa suas seções com no máximo três vãos verticais diferentes.',
  'design.rule.alignment.one-start-edge':
    'O conteúdo de uma coluna compartilha uma só borda de início.',
  'design.rule.alignment.near-miss':
    'Bordas que ficam de 1 a 3 unidades de distância são igualadas.',
  'design.rule.alignment.center-short-only':
    'Centralize só conteúdo curto; texto de mais de duas linhas alinha ao início.',
  'design.rule.alignment.baseline':
    'O texto numa linha alinha pela linha de base; ícones e controles alinham pelo centro.',
  'design.rule.hierarchy.one-primary-action': 'Uma visão tem uma só ação primária.',
  'design.rule.hierarchy.emphasis-order':
    'Ações secundárias têm menos ênfase que a ação primária.',
  'design.rule.hierarchy.text-levels': 'Uma tela usa no máximo três níveis de texto.',
  'design.rule.hierarchy.size-or-weight':
    'Os níveis de texto diferem em tamanho ou peso, nunca só na cor.',
  'design.rule.hierarchy.main-content-first':
    'O conteúdo principal vem primeiro na ordem de leitura.',
  'design.rule.typography.roles-only': 'O texto usa só os papéis de tipo da biblioteca.',
  'design.rule.typography.max-sizes': 'Uma tela usa no máximo quatro tamanhos de texto.',
  'design.rule.typography.line-length':
    'Uma linha de texto corrido tem de 45 a 75 caracteres.',
  'design.rule.typography.min-size':
    'O texto que as pessoas leem tem pelo menos 12 unidades.',
  'design.rule.typography.no-long-caps':
    'Nenhum texto de mais de três palavras é escrito em maiúsculas.',
  'design.rule.color.text-contrast':
    'O texto tem contraste de pelo menos 4,5:1 com o fundo; texto grande, pelo menos 3:1.',
  'design.rule.color.non-text-contrast':
    'As partes que identificam um controle ou seu estado, e os gráficos com significado, têm contraste de pelo menos 3:1 com o que está ao lado.',
  'design.rule.color.not-only-signal':
    'A cor nunca é o único sinal de um significado: ela vem com texto, ícone ou forma.',
  'design.rule.color.semantic':
    'Cores semânticas (erro, sucesso, aviso) são usadas só pelo seu significado.',
  'design.rule.color.tokens-only':
    'Superfícies, texto e ícones tiram a cor dos tokens da biblioteca, nunca de um valor literal.',
  'design.rule.layout.per-container-class':
    'Cada classe de contêiner tem seu próprio layout: um layout estreito não é esticado sobre um contêiner largo.',
  'design.rule.layout.max-content-width':
    'Num contêiner largo, o conteúdo de texto tem uma largura máxima.',
  'design.rule.layout.touch-target':
    'Um alvo de toque tem pelo menos 24 por 24 unidades, ou o mínimo que a biblioteca declara.',
  'design.rule.layout.scroll-and-fixed':
    'Barras e a ação primária ficam no lugar; o conteúdo rola.',
  'design.rule.layout.no-overlap':
    'Componentes irmãos não se sobrepõem, a menos que um flutue sobre os outros de propósito.',
  'design.rule.components.right-type':
    'Cada tarefa usa o tipo feito para ela: ação, navegação e seleção são tipos diferentes, e nenhum é reestilizado para parecer outro.',
  'design.rule.components.destructive-apart':
    'Uma ação destrutiva fica separada das demais e pede confirmação.',
  'design.rule.components.one-icon-set':
    'Os ícones vêm de um só conjunto, num só estilo e num só tamanho por contexto.',
  'design.rule.components.max-actions-in-bar':
    'Uma barra mostra no máximo três ações; as outras vão para um menu de excedentes.',
  'design.rule.forms.visible-label':
    'Todo campo tem um rótulo visível; um texto de exemplo não é rótulo.',
  'design.rule.forms.error-identified':
    'Um erro é descrito em texto ao lado do campo: o que está errado e como corrigir.',
  'design.rule.forms.grouped-ordered':
    'Os campos são agrupados por assunto, na ordem em que a pessoa pensa neles.',
  'design.rule.forms.required-marked':
    'Campos obrigatórios e opcionais são marcados do mesmo jeito em todo o formulário.',
  'design.rule.forms.helper-under-field':
    'O texto de ajuda fica sob o campo, e o texto de erro o substitui.',
  'design.rule.forms.primary-at-end':
    'A ação primária de um formulário vem depois do último campo.',
  'design.rule.states.covered':
    'Uma visão com dados tem os estados vazio, carregando, erro, parcial e sucesso.',
  'design.rule.states.next-step':
    'Um estado vazio e um estado de erro dizem o que aconteceu e oferecem o próximo passo.',
  'design.rule.states.disabled-vs-hidden':
    'O que a pessoa não pode fazer agora fica desabilitado; o que nunca se aplica fica oculto.',
  'design.rule.navigation.one-way-back':
    'Toda visão tem uma única forma visível de voltar.',
  'design.rule.navigation.destination-count':
    'Uma barra de navegação tem de três a cinco destinos.',
  'design.rule.navigation.current-place': 'O lugar atual está sempre visível.',
  'design.rule.content.verbs-on-actions': 'Um botão diz o que faz, com um verbo.',
  'design.rule.content.sentence-case':
    'Títulos, rótulos e botões usam maiúscula só no início da frase.',
  'design.rule.content.same-term': 'A mesma coisa tem o mesmo nome em todo lugar.',
  'design.rule.content.formatted-values':
    'Números, datas e valores em dinheiro são formatados para a pessoa, nunca crus.',
  'design.rule.accessibility.reading-order':
    'A ordem de leitura e a ordem de foco seguem a ordem visual.',
  'design.rule.accessibility.accessible-name':
    'Todo controle e toda imagem com significado têm um nome acessível.',
};
// portuguese-guard:end
