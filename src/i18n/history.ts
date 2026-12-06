// Texts of the History window, the History bar and the read-only review of a past version (stage
// #3219, GH4), kept apart from the general dictionaries as `review.ts` does; they enter them through
// `...historyEnUS` / `...historyPtBR`. The same rules hold: en-US is the base (it defines the keys),
// pt-BR is typed against it, and both have the same {parameters}.

export const historyEnUS = {
  // The synthetic proposal of a comparison and the rows that are not commits
  'history.proposal.title': '{a} → {b}',
  'history.uncommitted': 'Uncommitted changes',
  'history.root': 'Empty project',
  // The window
  'history.title': 'History',
  'history.listLabel': 'Commits',
  'history.empty': 'No commit changed this project.',
  'history.loadMore': 'Load more',
  'history.shallow': 'History starts here: this is a shallow clone.',
  // A row
  'history.row.menu': 'Actions for {name}',
  'history.row.changes': 'Changes in this commit',
  'history.unreadable': "Can't read the project at this commit",
  'history.unreadable.tip': 'Reason: {reason}',
  'history.summary.created': '{count} created',
  'history.summary.changed': '{count} changed',
  'history.summary.moved': '{count} moved',
  'history.summary.replaced': '{count} replaced',
  'history.summary.removed': '{count} removed',
  'history.summary.none': 'No changes',
  'history.summary.pending': '…',
  // The repository: connecting and what cannot be read (decisions 1 and 2)
  'history.connecting': 'Looking for the repository…',
  'history.noFolder': 'This project is not in a git repository the app can read.',
  'history.connect': 'Connect repository…',
  'history.refresh': 'Refresh',
  'history.retry': 'Try again',
  'history.allow': 'Allow reading the repository',
  'history.allowBody':
    'The app needs your permission to read the repository folder again.',
  'history.noRepo': 'No git repository in this folder.',
  'history.notInside': 'This folder does not contain the project folder.',
  'history.unsupported.worktree':
    'This repository keeps its data elsewhere (.git is a file: a worktree or a submodule), which the app cannot read.',
  'history.unsupported.alternates':
    'This repository borrows objects from another one (alternates), which the app cannot read.',
  'history.unsupported.sha256':
    'This repository uses SHA-256 hashes, which the app cannot read.',
  'history.unsupported.index-v1':
    'This repository has a version 1 pack index, which the app cannot read.',
  'history.error': "Couldn't read the repository.",
  // The History bar and the main bar
  'history.bar.label': 'History',
  'history.bar.viewing': 'Viewing {hash} · {subject}',
  'history.bar.viewingBare': 'Viewing {hash}',
  'history.bar.comparing': 'Comparing {a} → {b}',
  'history.bar.back': 'Back to the project',
  'history.bar.lfsOne': '1 image is in Git LFS and not in this clone.',
  'history.bar.lfsMany': '{count} images are in Git LFS and not in this clone.',
  'history.editLocked': 'A past version is read-only.',
  'history.carry.page': 'The page {name} is not in this version. The first page is open.',
  'history.carry.perspective':
    'The perspective {name} is not in this version. Full is open.',
  'history.carry.selection': 'The selected item is not on this page in this version.',
  // Restoring a version as a proposal (stage #3229, GR1)
  'history.restore.title': 'Restore {hash} · {subject}',
  'history.restore.description': 'Restored from commit {hash} ({date}, {author}).',
  'history.restore.descriptionNoAuthor': 'Restored from commit {hash} ({date}).',
  'history.restore.descriptionUnreadable':
    'The image {file} could not be read at that commit, so it was not restored.',
  // Restoring a version from the History view (stage #3229, GR3)
  'history.restore.action': 'Restore this version',
  'history.restore.actionHash': 'Restore {hash}',
  'history.restore.tip.running': 'A restore is already running.',
  'history.restore.tip.readOnly':
    'This project is read-only, so a version cannot be restored.',
  'history.restore.status.running': 'Restoring…',
  'history.restore.status.same': 'This version is the same as the project.',
  'history.restore.error.read-only': 'This project is read-only. Nothing was restored.',
  'history.restore.error.save-failed':
    "Couldn't save the project first. Nothing was restored.",
  'history.restore.error.write-failed':
    "Couldn't write the restore proposal. Nothing was changed.",
  'history.restore.error.exists':
    'Another proposal took the name of this restore. Try again.',
  'history.restore.error.not-found': "Couldn't find this commit in the repository.",
  'history.restore.error.unexpected':
    "Couldn't restore this version. Nothing was changed.",
  // The commit view's Before line (stage #4338, HC2)
  'history.bar.before': 'Showing the version before this commit',
  'history.bar.showCommit': 'Show this commit',
  // The Changes window (stage #4338, HC4, decisions 19 and 22)
  'history.changes.title': 'Changes',
  'history.changes.list': 'Changes by page',
  'history.changes.count': '{count} changes',
  'history.changes.countOne': '1 change',
  'history.changes.commit': '{hash} against its parent {parent}',
  'history.changes.root': '{hash} against an empty project',
  'history.changes.pair': '{a} → {b}',
  'history.changes.uncommitted': 'Uncommitted changes against {head}',
  'history.changes.other': 'Other changes',
  'history.changes.deleted': 'Deleted',
  'history.changes.empty': 'No changes in the project.',
  'history.changes.noParent':
    "This commit's parent cannot be read, so there is nothing to compare.",
} as const;

// portuguese-guard:begin pt-BR part of the bilingual module (decision 2 of #741)
export const historyPtBR: Record<keyof typeof historyEnUS, string> = {
  'history.proposal.title': '{a} → {b}',
  'history.uncommitted': 'Alterações não commitadas',
  'history.root': 'Projeto vazio',
  'history.title': 'Histórico',
  'history.listLabel': 'Commits',
  'history.empty': 'Nenhum commit alterou este projeto.',
  'history.loadMore': 'Carregar mais',
  'history.shallow': 'O histórico começa aqui: este é um clone raso.',
  'history.row.menu': 'Ações de {name}',
  'history.row.changes': 'Alterações neste commit',
  'history.unreadable': 'Não é possível ler o projeto neste commit',
  'history.unreadable.tip': 'Motivo: {reason}',
  'history.summary.created': '{count} criado(s)',
  'history.summary.changed': '{count} alterado(s)',
  'history.summary.moved': '{count} movido(s)',
  'history.summary.replaced': '{count} substituído(s)',
  'history.summary.removed': '{count} removido(s)',
  'history.summary.none': 'Sem alterações',
  'history.summary.pending': '…',
  'history.connecting': 'Procurando o repositório…',
  'history.noFolder':
    'Este projeto não está em um repositório git que o app consiga ler.',
  'history.connect': 'Conectar repositório…',
  'history.refresh': 'Atualizar',
  'history.retry': 'Tentar de novo',
  'history.allow': 'Permitir a leitura do repositório',
  'history.allowBody':
    'O app precisa da sua permissão para ler a pasta do repositório de novo.',
  'history.noRepo': 'Nenhum repositório git nesta pasta.',
  'history.notInside': 'Esta pasta não contém a pasta do projeto.',
  'history.unsupported.worktree':
    'Este repositório guarda os dados em outro lugar (.git é um arquivo: um worktree ou um submódulo), e o app não consegue lê-lo.',
  'history.unsupported.alternates':
    'Este repositório pega objetos emprestados de outro (alternates), e o app não consegue lê-lo.',
  'history.unsupported.sha256':
    'Este repositório usa hashes SHA-256, e o app não consegue lê-lo.',
  'history.unsupported.index-v1':
    'Este repositório tem um índice de pacote na versão 1, e o app não consegue lê-lo.',
  'history.error': 'Não foi possível ler o repositório.',
  'history.bar.label': 'Histórico',
  'history.bar.viewing': 'Vendo {hash} · {subject}',
  'history.bar.viewingBare': 'Vendo {hash}',
  'history.bar.comparing': 'Comparando {a} → {b}',
  'history.bar.back': 'Voltar ao projeto',
  'history.bar.lfsOne': '1 imagem está no Git LFS e não neste clone.',
  'history.bar.lfsMany': '{count} imagens estão no Git LFS e não neste clone.',
  'history.editLocked': 'Uma versão passada é somente leitura.',
  'history.carry.page':
    'A página {name} não existe nesta versão. A primeira página está aberta.',
  'history.carry.perspective':
    'A perspectiva {name} não existe nesta versão. A Completa está aberta.',
  'history.carry.selection': 'O item selecionado não está nesta página nesta versão.',
  'history.restore.title': 'Restaurar {hash} · {subject}',
  'history.restore.description': 'Restaurado do commit {hash} ({date}, {author}).',
  'history.restore.descriptionNoAuthor': 'Restaurado do commit {hash} ({date}).',
  'history.restore.descriptionUnreadable':
    'A imagem {file} não pôde ser lida nesse commit e não foi restaurada.',
  'history.restore.action': 'Restaurar esta versão',
  'history.restore.actionHash': 'Restaurar {hash}',
  'history.restore.tip.running': 'Já há uma restauração em andamento.',
  'history.restore.tip.readOnly':
    'Este projeto é somente leitura, então não dá para restaurar uma versão.',
  'history.restore.status.running': 'Restaurando…',
  'history.restore.status.same': 'Esta versão é igual ao projeto.',
  'history.restore.error.read-only':
    'Este projeto é somente leitura. Nada foi restaurado.',
  'history.restore.error.save-failed':
    'Não foi possível salvar o projeto antes. Nada foi restaurado.',
  'history.restore.error.write-failed':
    'Não foi possível gravar a proposta de restauração. Nada foi alterado.',
  'history.restore.error.exists':
    'Outra proposta tomou o nome desta restauração. Tente de novo.',
  'history.restore.error.not-found': 'Não foi possível achar este commit no repositório.',
  'history.restore.error.unexpected':
    'Não foi possível restaurar esta versão. Nada foi alterado.',
  'history.bar.before': 'Mostrando a versão anterior a este commit',
  'history.bar.showCommit': 'Mostrar este commit',
  'history.changes.title': 'Alterações',
  'history.changes.list': 'Alterações por página',
  'history.changes.count': '{count} alterações',
  'history.changes.countOne': '1 alteração',
  'history.changes.commit': '{hash} contra o pai {parent}',
  'history.changes.root': '{hash} contra um projeto vazio',
  'history.changes.pair': '{a} → {b}',
  'history.changes.uncommitted': 'Alterações não commitadas contra {head}',
  'history.changes.other': 'Outras alterações',
  'history.changes.deleted': 'Apagada',
  'history.changes.empty': 'Nenhuma alteração no projeto.',
  'history.changes.noParent':
    'O pai deste commit não pode ser lido, então não há com o que comparar.',
};
// portuguese-guard:end
