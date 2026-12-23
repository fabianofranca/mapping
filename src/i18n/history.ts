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
  'history.restore.tip.reviewing':
    'Finish or leave the review in progress to restore a version.',
  'history.restore.status.running': 'Restoring…',
  'history.restore.status.same': 'This version is the same as the project.',
  'history.restore.error.read-only': 'This project is read-only. Nothing was restored.',
  'history.restore.error.reviewing': 'A review is in progress. Nothing was restored.',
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
  'history.changes.place': '{page} › {container}',
  'history.changes.deleted': 'Deleted',
  'history.changes.newInCommit': 'New in this commit',
  'history.changes.new': 'New',
  'history.changes.empty': 'No changes in the project.',
  // The Changes window of a merge review (stage #5229, RV6, D15, D37)
  'history.changes.conflicts': 'Conflicts',
  'history.changes.incoming': 'Coming in directly',
  'history.changes.noConflicts':
    'No conflicts in this merge. Choose All to see what comes in.',
  'history.changes.filter.label': 'What to list',
  'history.changes.filter.conflicts': 'Only conflicts',
  'history.changes.filter.all': 'All',
  'history.changes.filter.noHistory':
    'Needs the History connected: what comes in is compared with the commit you are on (HEAD).',
  'history.changes.side.none': 'No choice',
  'history.changes.side.ours': 'Ours',
  'history.changes.side.theirs': 'Theirs',
  'history.changes.side.edited': 'Edited',
  'history.changes.side.mixed': 'Mixed',
  'history.changes.decision.undecided': 'Undecided',
  'history.changes.decision.accepted': 'Accepted',
  'history.changes.decision.rejected': 'Rejected',
  'history.changes.decision.mixed': 'Mixed',
  'history.changes.noParent':
    "This commit's parent cannot be read, so there is nothing to compare.",
  // The branch strip and New branch (stage #4763, GW2)
  'history.branch.current': 'Current branch · {hash}',
  'history.branch.detached': 'Detached at {hash}',
  'history.branch.new': 'New branch…',
  'history.branch.merge': 'Merge branch…',
  'history.newBranch.title': 'New branch',
  'history.newBranch.name': 'Name',
  'history.newBranch.hint': 'No spaces. Slashes group: feature/…, fix/…',
  'history.newBranch.from': 'From',
  'history.newBranch.fromCurrent': 'Current commit',
  'history.newBranch.fromOther': 'Another commit…',
  'history.newBranch.commit': 'Commit',
  'history.newBranch.currentCommit': '{subject} · {author} · {hash}',
  'history.newBranch.namePlaceholder': '<name>',
  'history.newBranch.switch': 'Switch to the new branch',
  'history.newBranch.switchOther':
    'Switching to another commit rewrites the files: use git switch {name} in the terminal',
  'history.newBranch.note':
    'The app writes the branch and HEAD in .git. The first time, it asks for write permission on the repository folder.',
  'history.newBranch.create': 'Create branch',
  'history.newBranch.created': 'Branch {name} created',
  'history.newBranch.rule.space': 'The name cannot contain spaces.',
  'history.newBranch.rule.control': 'The name cannot contain control characters.',
  'history.newBranch.rule.forbidden-char': 'The name cannot contain {char}.',
  'history.newBranch.rule.double-dot': 'The name cannot contain "..".',
  'history.newBranch.rule.at-brace': 'The name cannot contain "@{".',
  'history.newBranch.rule.double-slash': 'The name cannot contain "//".',
  'history.newBranch.rule.at-alone': 'The name cannot be just "@".',
  'history.newBranch.rule.component-dot':
    'A part of the name between slashes cannot start with a dot.',
  'history.newBranch.rule.component-lock':
    'A part of the name between slashes cannot end with ".lock".',
  'history.newBranch.rule.leading-dash': 'The name cannot start with "-".',
  'history.newBranch.rule.leading-slash': 'The name cannot start with "/".',
  'history.newBranch.rule.trailing-slash': 'The name cannot end with "/".',
  'history.newBranch.rule.trailing-dot': 'The name cannot end with a dot.',
  'history.newBranch.rule.head': 'The name cannot be HEAD.',
  'history.newBranch.rule.exists': 'A branch with this name already exists.',
  'history.newBranch.rule.clash': 'The name clashes with the branch {other}.',
  'history.newBranch.fail.permission': 'Write permission was not granted.',
  'history.newBranch.fail.locked':
    '{file} is locked by another git process. Nothing was written.',
  'history.newBranch.fail.ref-moved':
    'The branch moved; nothing was written. Refresh and try again.',
  'history.newBranch.fail.index-changed':
    'The index changed; nothing was written. Refresh and try again.',
  'history.newBranch.fail.unsupported':
    'The app cannot write this repository ({reason}).',
  'history.newBranch.fail.error': 'Could not create the branch.',
  // Commit (stage #4763, GW3)
  'history.commit.action': 'Commit…',
  'history.commit.title': 'Commit',
  'history.commit.branch': 'On branch {branch}',
  'history.commit.message': 'Message',
  'history.commit.messageHint': 'Required. The first line is the summary.',
  'history.commit.author': 'Author',
  'history.commit.name': 'Name',
  'history.commit.email': 'Email',
  'history.commit.source.config': 'from git config',
  'history.commit.source.last': 'last used',
  'history.commit.source.profile': 'from your profile',
  'history.commit.files': 'Files',
  'history.commit.change.added': 'added',
  'history.commit.change.modified': 'modified',
  'history.commit.change.deleted': 'deleted',
  'history.commit.outside': '{count} files outside the project',
  'history.commit.outsideOne': '1 file outside the project',
  'history.commit.outsideHint':
    'These were staged outside the app. The commit takes everything in the index.',
  'history.commit.noFiles': 'No changes to commit',
  'history.commit.loading': 'Reading the files…',
  'history.commit.note':
    'The app writes the commit straight to .git (objects, index and the branch ref). It runs no hooks and does not sign the commit.',
  'history.commit.gpgsign':
    'This repository asks for signed commits (commit.gpgsign). The app does not sign: this commit will not be signed.',
  'history.commit.submit': 'Commit',
  'history.commit.created': 'Committed {hash}',
  'history.commit.invalid.message': 'Write a message.',
  'history.commit.invalid.name': 'The name is required and has no < or >.',
  'history.commit.invalid.email': 'The email is required and has no < or >.',
  'history.commit.fail.permission': 'Write permission was not granted.',
  'history.commit.fail.locked':
    '{file} is locked by another git process. Nothing was committed. Close it or remove the stale lock, then try again.',
  'history.commit.fail.ref-moved':
    'The branch moved; nothing was committed. Refresh the History and try again.',
  'history.commit.fail.index-changed':
    'The index changed; nothing was committed. Refresh the History and try again.',
  'history.commit.fail.detached-head':
    'HEAD is detached. Create a branch first (New branch), then commit.',
  'history.commit.fail.unmerged':
    'The index has unmerged entries. Resolve them in the terminal, then commit.',
  'history.commit.fail.merge-in-progress':
    'A merge is in progress. Commit it from the merge notice, or finish it in the terminal.',
  'history.commit.fail.missing-index':
    'This repository has commits but no index file, so a commit would delete every file outside the project. Run git reset in the terminal, then commit.',
  'history.commit.fail.nothing-to-commit': 'No changes to commit.',
  'history.commit.fail.non-utf8-path':
    'The index has a path that is not UTF-8, which the app cannot keep. Commit from the terminal.',
  'history.commit.fail.lineEndings':
    'The app cannot convert the line endings of {path} the way git would (core.safecrlf or the ident attribute). Commit it from the terminal.',
  'history.commit.fail.path':
    'The app cannot commit {path} ({reason}). Commit it from the terminal.',
  'history.commit.fail.unsupported':
    'The app cannot write this repository ({reason}). Commit from the terminal.',
  'history.commit.fail.error': 'Could not commit. The branch was not moved.',
  'history.summary.files': '{count} files',
  'history.summary.filesOne': '1 file',
  'history.merge.title': 'Merge a branch into {branch}',
  'history.merge.steps': 'Steps',
  'history.merge.step.choose': 'Choose',
  'history.merge.step.review': 'Review conflicts',
  'history.merge.step.commit': 'Commit',
  'history.merge.filter': 'Filter branches',
  'history.merge.listLabel': 'Branches to merge',
  'history.merge.section.local': 'Local',
  'history.merge.section.remote': 'Remote · {remote}',
  'history.merge.none': 'No branch matches.',
  'history.merge.row.ahead': '{count} commits ahead',
  'history.merge.row.aheadOne': '1 commit ahead',
  'history.merge.row.aheadCapped': '{count}+ commits ahead',
  'history.merge.row.touches': 'touches the project',
  'history.merge.row.merged': 'already merged',
  'history.merge.checking': 'Checking the merge…',
  'history.merge.base': 'Common base: {hash} · {subject}',
  'history.merge.direct': '{count} changes come in directly',
  'history.merge.directOne': '1 change comes in directly',
  'history.merge.conflicts': '{count} conflicts in the project: you decide each one',
  'history.merge.conflictsOne': '1 conflict in the project: you decide it',
  'history.merge.outside': '{count} files outside the project come in the commit',
  'history.merge.outsideOne': '1 file outside the project comes in the commit',
  'history.merge.kept': '{count} items stay as ours',
  'history.merge.keptOne': '1 item stays as ours',
  'history.merge.next.conflicts': 'Next step: review the {count} conflicts',
  'history.merge.next.conflictsOne': 'Next step: review the conflict',
  'history.merge.next.commit':
    'No conflicts: review what comes in first, or merge right away',
  'history.merge.fastForward':
    'In the terminal this would be a fast-forward; the app creates a merge commit.',
  'history.merge.terminal.title': 'This merge has to be done in the terminal',
  'history.merge.terminal.hint': 'Prepare merge shows the steps.',
  'history.merge.refused.detached':
    'HEAD is detached. Switch to a branch in the terminal first.',
  'history.merge.refused.inProgress':
    'A merge is already in progress. Finish it, or run git status and then git merge --abort, in the terminal first.',
  'history.merge.refused.dirty':
    'These files have uncommitted changes the merge would overwrite:',
  'history.merge.refused.dirtyProject':
    'Commit them first: Uncommitted changes › Commit…',
  'history.merge.refused.dirtyOther': 'Commit or stash them first.',
  'history.merge.refused.untracked':
    'These untracked files are where the merge would write:',
  'history.merge.refused.untrackedFix': 'Move or remove them first.',
  'history.merge.refused.more': 'and {count} more',
  'history.merge.refused.locked':
    '{file} is locked by another git process. Close it or remove the stale lock, then try again.',
  'history.merge.refused.ref-moved':
    'The branch moved. Refresh the History and try again.',
  'history.merge.refused.index-changed':
    'The index changed. Refresh the History and try again.',
  'history.merge.refused.unsupported':
    'The app cannot write this repository ({reason}). Merge in the terminal.',
  'history.merge.error': 'The merge could not be planned. Try again.',
  'history.merge.discard': 'You can discard the merge until you commit.',
  'history.merge.prepare': 'Prepare merge',
  'history.merge.reviewFirst': 'Review first',
  'history.merge.mergeDirect': 'Merge directly',
  'history.merge.preparing': 'Preparing the merge…',
  'history.merge.prepareFail.permission': 'Write permission was not granted.',
  'history.merge.prepareFail.error': 'Could not prepare the merge. Try again.',
  'history.merge.incomplete':
    'The merge is in progress, but one step did not finish: {step}. Discard the merge to go back, or close this dialog and finish it.',
  'history.merge.incompleteStep.proposal': 'writing the merge proposal',
  'history.merge.incompleteStep.project': 'saving the merged project',
  'history.merge.incompleteStep.stage': 'staging mapping.json',
  'history.mergeNotice.title': 'The merge of {branch} is not committed yet',
  'history.mergeNotice.text':
    'The files are already merged. Commit the merge to conclude it, or discard it to go back.',
  'history.mergeNotice.commit': 'Commit merge…',
  'history.mergeNotice.review': 'Review merge',
  'history.mergeNotice.discard': 'Discard merge',
  'history.mergeNotice.confirmTitle': 'Discard the merge?',
  'history.mergeNotice.confirmText': 'Edits made since the merge started are lost.',
  'history.mergeNotice.discarded': 'Merge discarded',
  'history.mergeNotice.terminal':
    'This merge was started in the terminal. To give it up there, run git status first, then git merge --abort.',
  'history.mergeNotice.terminalWhy':
    'The app cannot refresh the index file stats, so git merge --abort can say files are not up to date until git status has run.',
  'history.mergeNotice.fail.permission': 'Write permission was not granted.',
  'history.mergeNotice.fail.error': 'Could not discard the merge. Try again.',
  'history.mergeNotice.fail.busy':
    'Finish the edit in progress, then discard the merge again.',
  'history.mergeNotice.fail.notOwn':
    'This merge was not started by the app. Run git status, then abort it with git merge --abort in the terminal.',
  'history.mergeNotice.fail.incomplete':
    'The files went back, but one step did not finish: {step}. Discard the merge again.',
  'history.branch.mergeInProgress': 'merge in progress',
  'history.branch.blocked': 'Finish or discard the merge first.',
  'history.commit.mergeTitle': 'Commit merge',
  'history.commit.parents': 'Parents',
  'history.commit.parentOurs': 'ours {hash}',
  'history.commit.parentTheirs': 'theirs {hash}',
  'history.commit.mergeResolved':
    '{count} conflicts resolved in Mapping ({theirs} theirs, {ours} ours)',
  'history.commit.mergeResolvedOne':
    '1 conflict resolved in Mapping ({theirs} theirs, {ours} ours)',
  'history.commit.mergeResolvedEdited':
    '{count} conflicts resolved in Mapping ({theirs} theirs, {ours} ours, {edited} edited)',
  'history.commit.mergeNotNow': 'Not now',
  'history.commit.mergeCreated': 'Merge committed {hash}',
  'history.commit.fail.unmergedPath':
    '{path} is still in conflict: git add it in the terminal, then commit.',
  'history.commit.fail.merge-proposal-open': 'Apply the merge proposal first.',
  'history.mergeTerminal.title': 'Merge {branch} in the terminal',
  'history.mergeTerminal.intro':
    'The app cannot prepare this merge itself, for these reasons:',
  'history.mergeTerminal.reason.no-base':
    'The branches have no common ancestor (unrelated histories).',
  'history.mergeTerminal.reason.criss-cross':
    'The branches have more than one best common ancestor, which git resolves with a virtual base.',
  'history.mergeTerminal.reason.shallow':
    'The history is shallow: the merge base is beyond the cut.',
  'history.mergeTerminal.reason.conflict':
    '{path} was changed on both sides ({kind}), {where}.',
  'history.mergeTerminal.reason.differentProjects':
    'The two branches hold different projects (different project ids).',
  'history.mergeTerminal.reason.projectRemoved':
    'The other branch removes the project (its mapping.json).',
  'history.mergeTerminal.reason.unreadable': 'The project on {side} cannot be read.',
  'history.mergeTerminal.side.base': 'the common base',
  'history.mergeTerminal.side.ours': 'this branch',
  'history.mergeTerminal.side.theirs': 'the branch to merge',
  'history.mergeTerminal.kind.content': 'both changed it',
  'history.mergeTerminal.kind.add-add': 'both added it',
  'history.mergeTerminal.kind.modify-delete': 'one changed it, the other deleted it',
  'history.mergeTerminal.kind.file-folder':
    'it is a file on one side and a folder on the other',
  'history.mergeTerminal.kind.mode': 'the modes differ',
  'history.mergeTerminal.where.inside': 'in the project',
  'history.mergeTerminal.where.outside': 'outside the project',
  'history.mergeTerminal.step1': 'Start the merge',
  'history.mergeTerminal.step2': 'Resolve the files in your editor',
  'history.mergeTerminal.step3': 'Come back to the app',
  'history.mergeTerminal.step3.driver':
    'The merge proposal for mapping.json opens in the review.',
  'history.mergeTerminal.step3.plain':
    'git leaves conflict markers in mapping.json. See the Git merge driver section of docs/MCP.md to set it up.',
  'history.mergeTerminal.step4': 'Stage the result and commit',
  'history.mergeTerminal.copy': 'Copy',
  'history.mergeTerminal.copied': 'Copied',
  'history.mergeTerminal.copyFailed': 'Could not copy',
  'history.mergeTerminal.copyLabel': 'Copy: {command}',
  // BR4 dialog keys
  'history.switch.changes.title': 'Switch to {branch}',
  'history.switch.changes.intro': 'These files have changes that are not committed:',
  'history.switch.choice.commit': 'Commit first…',
  'history.switch.choice.takeAlong': 'Take the changes along',
  'history.switch.choice.discard': 'Discard the changes and switch',
  'history.switch.commit.disabled':
    'The app commits only the project folder: commit these files in the terminal.',
  'history.switch.takeAlong.disabled': '{path} also changes in {branch}.',
  'history.switch.takeAlong.command': 'To carry them along, run this in the terminal:',
  'history.switch.discard.warning':
    'The {count} changes are lost. This cannot be undone.',
  'history.switch.discard.warningOne': 'The change is lost. This cannot be undone.',
  'history.switch.action.commit': 'Commit…',
  'history.switch.action.takeAlong': 'Switch',
  'history.switch.action.discard': 'Discard and switch',
  'history.switch.missing.title': 'Project not in {branch}',
  'history.switch.missing.body':
    '{project} does not exist in {branch}. Switching closes the project and returns to the start screen.',
  'history.switch.missing.thisProject': 'The project',
  'history.switch.missing.confirm': 'Switch and close',
  'history.switch.detached.title': 'Commits no branch has',
  'history.switch.detached.body':
    'These commits are only in the detached HEAD. After leaving it, they are hard to find again.',
  'history.switch.detached.more': 'and {count} more',
  'history.switch.detached.moreUnknown': 'and more',
  'history.switch.detached.name': 'Keep them in a new branch',
  'history.switch.detached.create': 'Create branch and switch',
  'history.switch.detached.drop': 'Switch without keeping',
  'history.switch.refusal.title': 'Cannot switch to {branch}',
  'history.switch.refusal.copy': 'Switch in the terminal instead:',
  'history.switch.refusal.mergeInProgress':
    'A merge is in progress. Finish or abort it first.',
  'history.switch.refusal.locked':
    '{file} exists, so another git process may be running. Wait for it to finish; the app never removes a lock.',
  'history.switch.refusal.inTheWay':
    'Untracked files are where the switch would write. Move or delete these files first:',
  'history.switch.refusal.elsewhere': 'This branch is checked out in another worktree.',
  'history.switch.refusal.filter':
    'A file the switch writes uses a filter (such as LFS) that the app cannot apply.',
  'history.switch.refusal.symlink':
    'A file the switch writes is a symbolic link, which the app cannot write.',
  'history.switch.refusal.submodule':
    'The switch writes a submodule, which the app cannot write.',
  'history.switch.refusal.executable':
    'A file the switch writes is executable (100755) and core.filemode is true: the app cannot write it.',
  'history.switch.refusal.sparse':
    'A sparse checkout is in use, which the app cannot write.',
  'history.switch.refusal.configWrite':
    'The app cannot write .git/config, which a branch from a remote needs for its tracking. Run this in the terminal:',
  'history.switch.refusal.fileFolder':
    'A path is a file on one side and a folder on the other.',
  'history.switch.refusal.moved':
    'The folder changed between the check and the write. Nothing was written.',
  'history.switch.refusal.other': 'The app cannot switch here ({reason}).',
  'history.switch.fail.busy': 'Finish the current gesture or save first, then try again.',
  'history.switch.fail.permission': 'Write permission was not granted.',
  'history.switch.fail.error': 'Could not switch. Nothing was changed.',
  'history.switch.fail.invalid': 'The local branch {name} cannot be created.',
  'history.switch.fail.commit': 'Could not commit. Nothing was switched.',
  'history.switch.retry': 'Try again',
  'history.switch.summary.none': 'The project did not change',
  'history.switch.notice.switched': 'Now on {branch}',
  'history.switch.notice.back': 'Back to {branch}',
  'history.switch.notice.missing':
    '{project} does not exist in {branch}; the project was closed.',
  // BR4 store-agent keys
  'history.newBranch.fromBranch': "{name}'s tip",
  // BR4 picker keys
  'history.picker.label': 'Branch list',
  'history.picker.fetchNote': 'As of the last fetch',
  'history.picker.current': 'current',
  'history.picker.merged': 'merged',
  'history.picker.empty': 'No branch matches.',
  'history.picker.counts': '↑{ahead} ↓{behind}',
  'history.picker.countsTitle':
    '{ahead} only on this branch, {behind} only on the current one',
  'history.picker.menu': 'Actions for {name}',
  'history.picker.switch': 'Switch to this branch',
  'history.picker.newFrom': 'New branch from here…',
  'history.picker.mergeInto': 'Merge into {branch}…',
  'history.picker.copy': 'Copy name',
  'history.picker.onThis': 'You are on this branch',
  'history.picker.localExists': 'The local branch {name} exists: switch to it',
  'history.picker.leaveReview': 'Leave the review first',
  'history.picker.progress': 'Switching to {branch}… {done} of {total} files',
  'history.picker.open': 'Open the branch list ({name})',
  // BR5 delete keys
  'history.picker.delete': 'Delete branch…',
  'history.picker.deleteCurrent': 'Switch to another branch before deleting this one.',
  'history.delete.title': 'Delete branch {name}',
  'history.delete.plain':
    'Delete the branch {name}? Every commit on it is also on another branch, so none is lost.',
  'history.delete.danger':
    'No other branch has the commits below. Once {name} is deleted they belong to no branch: Undo or the tip hash is the only way back.',
  'history.delete.commits': 'Commits only on {name}',
  'history.delete.more': 'and {count} more',
  'history.delete.moreUnknown':
    'and possibly more: the history is cut or too long to count',
  'history.delete.tip': 'Tip of {name}',
  'history.delete.copyTip': 'Copy',
  'history.delete.tipCopied': 'Copied',
  'history.delete.anyway': 'Delete anyway',
  'history.delete.confirm': 'Delete',
  'history.delete.remote':
    'This does not delete the branch on the remote. To delete it there too, run:',
  'history.delete.refusal.title': 'Cannot delete {branch}',
  'history.delete.refusal.copy': 'Delete in the terminal instead:',
  'history.delete.refusal.current': 'This is the branch you are on.',
  'history.delete.refusal.configWrite':
    'This branch has settings in .git/config that the app cannot change. Run this in the terminal:',
  'history.delete.refusal.other': 'The app cannot delete here ({reason}).',
  'history.delete.fail.error': 'Could not delete. Nothing was changed.',
  'history.delete.fail.missing': 'The branch no longer exists.',
  'history.delete.fail.changed':
    'The branch changed since this was shown. Close this and open Delete branch again.',
  'history.delete.notice': 'Branch {branch} deleted (was {hash})',
  'history.delete.undo': 'Undo',
  'history.delete.undoFail.error': 'Could not bring the branch back.',
  'history.delete.undoFail.taken':
    'A branch named {name} exists now, so it cannot be brought back.',
  // E2: the restored notice and the waiting restore notice (stage #5290)
  'history.restoredNotice.text':
    'Version {hash} restored. Its changes are not committed yet.',
  'history.restoredNotice.commit': 'Commit…',
  'history.restoreWaiting.text': 'Restore of {hash} waiting for review',
  'history.restoreWaiting.review': 'Review',
  'history.restoreWaiting.discard': 'Discard',
  'history.restoreWaiting.discardTitle': 'Discard this restore proposal?',
  'history.restoreWaiting.discardBody': 'Its folder is removed from the project.',
  'history.restoreWaiting.discardConfirm': 'Discard',
  'history.restoreWaiting.discardFailed': 'Could not discard the restore proposal.',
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
  'history.restore.tip.reviewing':
    'Conclua ou saia da revisão em andamento para restaurar uma versão.',
  'history.restore.status.running': 'Restaurando…',
  'history.restore.status.same': 'Esta versão é igual ao projeto.',
  'history.restore.error.read-only':
    'Este projeto é somente leitura. Nada foi restaurado.',
  'history.restore.error.reviewing': 'Há uma revisão em andamento. Nada foi restaurado.',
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
  'history.changes.place': '{page} › {container}',
  'history.changes.deleted': 'Apagada',
  'history.changes.newInCommit': 'Novo neste commit',
  'history.changes.new': 'Novo',
  'history.changes.empty': 'Nenhuma alteração no projeto.',
  'history.changes.conflicts': 'Conflitos',
  'history.changes.incoming': 'Entram direto',
  'history.changes.noConflicts':
    'Nenhum conflito neste merge. Escolha Tudo para ver o que entra.',
  'history.changes.filter.label': 'O que listar',
  'history.changes.filter.conflicts': 'Só conflitos',
  'history.changes.filter.all': 'Tudo',
  'history.changes.filter.noHistory':
    'Precisa do Histórico conectado: o que entra é comparado com o commit em que você está (HEAD).',
  'history.changes.side.none': 'Sem escolha',
  'history.changes.side.ours': 'Nosso',
  'history.changes.side.theirs': 'Deles',
  'history.changes.side.edited': 'Editado',
  'history.changes.side.mixed': 'Misto',
  'history.changes.decision.undecided': 'Sem decisão',
  'history.changes.decision.accepted': 'Aceita',
  'history.changes.decision.rejected': 'Rejeitada',
  'history.changes.decision.mixed': 'Misto',
  'history.changes.noParent':
    'O pai deste commit não pode ser lido, então não há com o que comparar.',
  // A faixa da branch e Nova branch (etapa #4763, GW2)
  'history.branch.current': 'Branch atual · {hash}',
  'history.branch.detached': 'Desanexado em {hash}',
  'history.branch.new': 'Nova branch…',
  'history.branch.merge': 'Mesclar branch…',
  'history.newBranch.title': 'Nova branch',
  'history.newBranch.name': 'Nome',
  'history.newBranch.hint': 'Sem espaços. Barras agrupam: feature/…, fix/…',
  'history.newBranch.from': 'A partir de',
  'history.newBranch.fromCurrent': 'Commit atual',
  'history.newBranch.fromOther': 'Outro commit…',
  'history.newBranch.commit': 'Commit',
  'history.newBranch.currentCommit': '{subject} · {author} · {hash}',
  'history.newBranch.namePlaceholder': '<name>',
  'history.newBranch.switch': 'Mudar para a nova branch',
  'history.newBranch.switchOther':
    'Mudar para outro commit reescreve os arquivos: use git switch {name} no terminal',
  'history.newBranch.note':
    'O app grava a branch e o HEAD em .git. Na primeira vez, pede permissão de escrita na pasta do repositório.',
  'history.newBranch.create': 'Criar branch',
  'history.newBranch.created': 'Branch {name} criada',
  'history.newBranch.rule.space': 'O nome não pode ter espaços.',
  'history.newBranch.rule.control': 'O nome não pode ter caracteres de controle.',
  'history.newBranch.rule.forbidden-char': 'O nome não pode ter {char}.',
  'history.newBranch.rule.double-dot': 'O nome não pode ter "..".',
  'history.newBranch.rule.at-brace': 'O nome não pode ter "@{".',
  'history.newBranch.rule.double-slash': 'O nome não pode ter "//".',
  'history.newBranch.rule.at-alone': 'O nome não pode ser apenas "@".',
  'history.newBranch.rule.component-dot':
    'Uma parte do nome entre barras não pode começar com ponto.',
  'history.newBranch.rule.component-lock':
    'Uma parte do nome entre barras não pode terminar em ".lock".',
  'history.newBranch.rule.leading-dash': 'O nome não pode começar com "-".',
  'history.newBranch.rule.leading-slash': 'O nome não pode começar com "/".',
  'history.newBranch.rule.trailing-slash': 'O nome não pode terminar com "/".',
  'history.newBranch.rule.trailing-dot': 'O nome não pode terminar com ponto.',
  'history.newBranch.rule.head': 'O nome não pode ser HEAD.',
  'history.newBranch.rule.exists': 'Já existe uma branch com este nome.',
  'history.newBranch.rule.clash': 'O nome conflita com a branch {other}.',
  'history.newBranch.fail.permission': 'A permissão de escrita não foi concedida.',
  'history.newBranch.fail.locked':
    '{file} está travado por outro processo do git. Nada foi gravado.',
  'history.newBranch.fail.ref-moved':
    'A branch mudou; nada foi gravado. Atualize e tente de novo.',
  'history.newBranch.fail.index-changed':
    'O índice mudou; nada foi gravado. Atualize e tente de novo.',
  'history.newBranch.fail.unsupported':
    'O app não consegue gravar neste repositório ({reason}).',
  'history.newBranch.fail.error': 'Não foi possível criar a branch.',
  // Commit (stage #4763, GW3)
  'history.commit.action': 'Commitar…',
  'history.commit.title': 'Commitar',
  'history.commit.branch': 'Na branch {branch}',
  'history.commit.message': 'Mensagem',
  'history.commit.messageHint': 'Obrigatória. A primeira linha é o resumo.',
  'history.commit.author': 'Autor',
  'history.commit.name': 'Nome',
  'history.commit.email': 'E-mail',
  'history.commit.source.config': 'da configuração do git',
  'history.commit.source.last': 'último usado',
  'history.commit.source.profile': 'do seu perfil',
  'history.commit.files': 'Arquivos',
  'history.commit.change.added': 'novo',
  'history.commit.change.modified': 'alterado',
  'history.commit.change.deleted': 'removido',
  'history.commit.outside': '{count} arquivos fora do projeto',
  'history.commit.outsideOne': '1 arquivo fora do projeto',
  'history.commit.outsideHint':
    'Foram preparados fora do app. O commit leva tudo o que está no índice.',
  'history.commit.noFiles': 'Nada para commitar',
  'history.commit.loading': 'Lendo os arquivos…',
  'history.commit.note':
    'O app grava o commit direto no .git (objetos, índice e a referência da branch). Não roda hooks e não assina o commit.',
  'history.commit.gpgsign':
    'Este repositório pede commits assinados (commit.gpgsign). O app não assina: este commit não será assinado.',
  'history.commit.submit': 'Commitar',
  'history.commit.created': 'Commit {hash} feito',
  'history.commit.invalid.message': 'Escreva uma mensagem.',
  'history.commit.invalid.name': 'O nome é obrigatório e não tem < nem >.',
  'history.commit.invalid.email': 'O e-mail é obrigatório e não tem < nem >.',
  'history.commit.fail.permission': 'A permissão de escrita não foi concedida.',
  'history.commit.fail.locked':
    '{file} está travado por outro processo do git. Nada foi commitado. Feche-o ou remova o lock antigo e tente de novo.',
  'history.commit.fail.ref-moved':
    'A branch mudou; nada foi commitado. Atualize o Histórico e tente de novo.',
  'history.commit.fail.index-changed':
    'O índice mudou; nada foi commitado. Atualize o Histórico e tente de novo.',
  'history.commit.fail.detached-head':
    'O HEAD está solto. Crie uma branch primeiro (Nova branch) e depois commite.',
  'history.commit.fail.unmerged':
    'O índice tem entradas não mescladas. Resolva no terminal e depois commite.',
  'history.commit.fail.merge-in-progress':
    'Há uma mesclagem em andamento. Commite pelo aviso da mesclagem, ou termine no terminal.',
  'history.commit.fail.missing-index':
    'Este repositório tem commits mas não tem o arquivo de índice, e um commit apagaria todos os arquivos fora do projeto. Rode git reset no terminal e commite.',
  'history.commit.fail.nothing-to-commit': 'Nada para commitar.',
  'history.commit.fail.non-utf8-path':
    'O índice tem um caminho que não é UTF-8, e o app não consegue mantê-lo. Commite pelo terminal.',
  'history.commit.fail.lineEndings':
    'O app não consegue converter os fins de linha de {path} como o git faria (core.safecrlf ou o atributo ident). Commite pelo terminal.',
  'history.commit.fail.path':
    'O app não consegue commitar {path} ({reason}). Commite pelo terminal.',
  'history.commit.fail.unsupported':
    'O app não consegue gravar neste repositório ({reason}). Commite pelo terminal.',
  'history.commit.fail.error': 'Não foi possível commitar. O branch não foi movido.',
  'history.summary.files': '{count} arquivos',
  'history.summary.filesOne': '1 arquivo',
  'history.merge.title': 'Mesclar uma branch em {branch}',
  'history.merge.steps': 'Etapas',
  'history.merge.step.choose': 'Escolher',
  'history.merge.step.review': 'Revisar conflitos',
  'history.merge.step.commit': 'Commitar',
  'history.merge.filter': 'Filtrar branches',
  'history.merge.listLabel': 'Branches para mesclar',
  'history.merge.section.local': 'Locais',
  'history.merge.section.remote': 'Remotas · {remote}',
  'history.merge.none': 'Nenhuma branch corresponde.',
  'history.merge.row.ahead': '{count} commits à frente',
  'history.merge.row.aheadOne': '1 commit à frente',
  'history.merge.row.aheadCapped': '{count}+ commits à frente',
  'history.merge.row.touches': 'altera o projeto',
  'history.merge.row.merged': 'já mesclada',
  'history.merge.checking': 'Verificando a mesclagem…',
  'history.merge.base': 'Base comum: {hash} · {subject}',
  'history.merge.direct': '{count} alterações entram direto',
  'history.merge.directOne': '1 alteração entra direto',
  'history.merge.conflicts': '{count} conflitos no projeto: você decide cada um',
  'history.merge.conflictsOne': '1 conflito no projeto: você decide',
  'history.merge.outside': '{count} arquivos fora do projeto entram no commit',
  'history.merge.outsideOne': '1 arquivo fora do projeto entra no commit',
  'history.merge.kept': '{count} itens ficam como estão',
  'history.merge.keptOne': '1 item fica como está',
  'history.merge.next.conflicts': 'Próximo passo: revisar os {count} conflitos',
  'history.merge.next.conflictsOne': 'Próximo passo: revisar o conflito',
  'history.merge.next.commit':
    'Sem conflitos: revise o que entra antes, ou mescle direto',
  'history.merge.fastForward':
    'No terminal isto seria um fast-forward; o app cria um commit de mesclagem.',
  'history.merge.terminal.title': 'Esta mesclagem precisa ser feita no terminal',
  'history.merge.terminal.hint': 'Preparar mesclagem mostra os passos.',
  'history.merge.refused.detached':
    'O HEAD está solto. Mude para uma branch no terminal primeiro.',
  'history.merge.refused.inProgress':
    'Já existe uma mesclagem em andamento. Conclua, ou rode git status e depois git merge --abort, no terminal primeiro.',
  'history.merge.refused.dirty':
    'Estes arquivos têm alterações não commitadas que a mesclagem sobrescreveria:',
  'history.merge.refused.dirtyProject':
    'Faça o commit antes: Alterações não commitadas › Commitar…',
  'history.merge.refused.dirtyOther': 'Faça commit ou stash antes.',
  'history.merge.refused.untracked':
    'Estes arquivos não rastreados estão onde a mesclagem escreveria:',
  'history.merge.refused.untrackedFix': 'Mova ou remova antes.',
  'history.merge.refused.more': 'e mais {count}',
  'history.merge.refused.locked':
    '{file} está bloqueado por outro processo do git. Feche-o ou remova o bloqueio antigo e tente de novo.',
  'history.merge.refused.ref-moved':
    'A branch mudou. Atualize o Histórico e tente de novo.',
  'history.merge.refused.index-changed':
    'O índice mudou. Atualize o Histórico e tente de novo.',
  'history.merge.refused.unsupported':
    'O app não consegue escrever neste repositório ({reason}). Mescle no terminal.',
  'history.merge.error': 'Não foi possível planejar a mesclagem. Tente de novo.',
  'history.merge.discard': 'Você pode descartar a mesclagem até fazer o commit.',
  'history.merge.prepare': 'Preparar mesclagem',
  'history.merge.reviewFirst': 'Revisar antes',
  'history.merge.mergeDirect': 'Mesclar direto',
  'history.merge.preparing': 'Preparando a mesclagem…',
  'history.merge.prepareFail.permission': 'A permissão de escrita não foi concedida.',
  'history.merge.prepareFail.error':
    'Não foi possível preparar a mesclagem. Tente de novo.',
  'history.merge.incomplete':
    'A mesclagem está em andamento, mas um passo não terminou: {step}. Descarte a mesclagem para voltar, ou feche este diálogo e conclua.',
  'history.merge.incompleteStep.proposal': 'gravar a proposta de mesclagem',
  'history.merge.incompleteStep.project': 'salvar o projeto mesclado',
  'history.merge.incompleteStep.stage': 'preparar o mapping.json no índice',
  'history.mergeNotice.title': 'A mesclagem de {branch} ainda não foi commitada',
  'history.mergeNotice.text':
    'Os arquivos já estão mesclados. Faça o commit da mesclagem para concluir, ou descarte para voltar.',
  'history.mergeNotice.commit': 'Commitar mesclagem…',
  'history.mergeNotice.review': 'Revisar merge',
  'history.mergeNotice.discard': 'Descartar mesclagem',
  'history.mergeNotice.confirmTitle': 'Descartar a mesclagem?',
  'history.mergeNotice.confirmText':
    'As edições feitas desde que a mesclagem começou serão perdidas.',
  'history.mergeNotice.discarded': 'Mesclagem descartada',
  'history.mergeNotice.terminal':
    'Esta mesclagem foi iniciada no terminal. Para desistir dela lá, rode git status primeiro e depois git merge --abort.',
  'history.mergeNotice.terminalWhy':
    'O app não consegue atualizar as estatísticas de arquivo do índice, então o git merge --abort pode dizer que há arquivos desatualizados até o git status rodar.',
  'history.mergeNotice.fail.permission': 'A permissão de escrita não foi concedida.',
  'history.mergeNotice.fail.error':
    'Não foi possível descartar a mesclagem. Tente de novo.',
  'history.mergeNotice.fail.busy':
    'Termine a edição em andamento e descarte a mesclagem de novo.',
  'history.mergeNotice.fail.notOwn':
    'Esta mesclagem não foi iniciada pelo app. Rode git status e depois aborte com git merge --abort no terminal.',
  'history.mergeNotice.fail.incomplete':
    'Os arquivos voltaram, mas um passo não terminou: {step}. Descarte a mesclagem de novo.',
  'history.branch.mergeInProgress': 'merge em andamento',
  'history.branch.blocked': 'Conclua ou descarte a mesclagem primeiro.',
  'history.commit.mergeTitle': 'Commitar mesclagem',
  'history.commit.parents': 'Pais',
  'history.commit.parentOurs': 'nosso {hash}',
  'history.commit.parentTheirs': 'deles {hash}',
  'history.commit.mergeResolved':
    '{count} conflitos resolvidos no Mapping ({theirs} deles, {ours} nossos)',
  'history.commit.mergeResolvedOne':
    '1 conflito resolvido no Mapping ({theirs} deles, {ours} nossos)',
  'history.commit.mergeResolvedEdited':
    '{count} conflitos resolvidos no Mapping ({theirs} deles, {ours} nossos, {edited} editados)',
  'history.commit.mergeNotNow': 'Agora não',
  'history.commit.mergeCreated': 'Mesclagem commitada {hash}',
  'history.commit.fail.unmergedPath':
    '{path} ainda está em conflito: faça git add no terminal e depois o commit.',
  'history.commit.fail.merge-proposal-open': 'Aplique a proposta de mesclagem primeiro.',
  'history.mergeTerminal.title': 'Mesclar {branch} no terminal',
  'history.mergeTerminal.intro':
    'O app não consegue preparar esta mesclagem sozinho, pelos motivos:',
  'history.mergeTerminal.reason.no-base':
    'As branches não têm ancestral comum (históricos sem relação).',
  'history.mergeTerminal.reason.criss-cross':
    'As branches têm mais de um melhor ancestral comum, que o git resolve com uma base virtual.',
  'history.mergeTerminal.reason.shallow':
    'O histórico é raso: a base da mesclagem está além do corte.',
  'history.mergeTerminal.reason.conflict':
    '{path} foi alterado nos dois lados ({kind}), {where}.',
  'history.mergeTerminal.reason.differentProjects':
    'As duas branches têm projetos diferentes (ids de projeto diferentes).',
  'history.mergeTerminal.reason.projectRemoved':
    'A outra branch remove o projeto (o mapping.json dele).',
  'history.mergeTerminal.reason.unreadable': 'O projeto em {side} não pode ser lido.',
  'history.mergeTerminal.side.base': 'a base comum',
  'history.mergeTerminal.side.ours': 'esta branch',
  'history.mergeTerminal.side.theirs': 'a branch a mesclar',
  'history.mergeTerminal.kind.content': 'os dois alteraram',
  'history.mergeTerminal.kind.add-add': 'os dois adicionaram',
  'history.mergeTerminal.kind.modify-delete': 'um alterou, o outro apagou',
  'history.mergeTerminal.kind.file-folder': 'é arquivo de um lado e pasta do outro',
  'history.mergeTerminal.kind.mode': 'os modos diferem',
  'history.mergeTerminal.where.inside': 'no projeto',
  'history.mergeTerminal.where.outside': 'fora do projeto',
  'history.mergeTerminal.step1': 'Inicie a mesclagem',
  'history.mergeTerminal.step2': 'Resolva os arquivos no seu editor',
  'history.mergeTerminal.step3': 'Volte ao app',
  'history.mergeTerminal.step3.driver':
    'A proposta de mesclagem do mapping.json abre na revisão.',
  'history.mergeTerminal.step3.plain':
    'O git deixa marcadores de conflito no mapping.json. Veja a seção Git merge driver de docs/MCP.md para configurar.',
  'history.mergeTerminal.step4': 'Adicione o resultado e faça o commit',
  'history.mergeTerminal.copy': 'Copiar',
  'history.mergeTerminal.copied': 'Copiado',
  'history.mergeTerminal.copyFailed': 'Não foi possível copiar',
  'history.mergeTerminal.copyLabel': 'Copiar: {command}',
  // BR4 dialog keys
  'history.switch.changes.title': 'Trocar para {branch}',
  'history.switch.changes.intro':
    'Estes arquivos têm alterações que não foram commitadas:',
  'history.switch.choice.commit': 'Commitar antes…',
  'history.switch.choice.takeAlong': 'Levar as alterações junto',
  'history.switch.choice.discard': 'Descartar as alterações e trocar',
  'history.switch.commit.disabled':
    'O app só commita a pasta do projeto: commite estes arquivos no terminal.',
  'history.switch.takeAlong.disabled': '{path} também muda em {branch}.',
  'history.switch.takeAlong.command': 'Para levá-las junto, rode no terminal:',
  'history.switch.discard.warning':
    'As {count} alterações são perdidas. Isto não pode ser desfeito.',
  'history.switch.discard.warningOne':
    'A alteração é perdida. Isto não pode ser desfeito.',
  'history.switch.action.commit': 'Commitar…',
  'history.switch.action.takeAlong': 'Trocar',
  'history.switch.action.discard': 'Descartar e trocar',
  'history.switch.missing.title': 'Projeto ausente em {branch}',
  'history.switch.missing.body':
    '{project} não existe em {branch}. Trocar fecha o projeto e volta para a tela inicial.',
  'history.switch.missing.thisProject': 'O projeto',
  'history.switch.missing.confirm': 'Trocar e fechar',
  'history.switch.detached.title': 'Commits que nenhum branch tem',
  'history.switch.detached.body':
    'Estes commits só estão no HEAD destacado. Depois de sair dele, ficam difíceis de achar.',
  'history.switch.detached.more': 'e mais {count}',
  'history.switch.detached.moreUnknown': 'e mais',
  'history.switch.detached.name': 'Guardá-los em um novo branch',
  'history.switch.detached.create': 'Criar branch e trocar',
  'history.switch.detached.drop': 'Trocar sem guardar',
  'history.switch.refusal.title': 'Não é possível trocar para {branch}',
  'history.switch.refusal.copy': 'Troque pelo terminal:',
  'history.switch.refusal.mergeInProgress':
    'Há uma mesclagem em andamento. Conclua ou aborte antes.',
  'history.switch.refusal.locked':
    '{file} existe, então outro processo do git pode estar rodando. Espere terminar; o app nunca remove um lock.',
  'history.switch.refusal.inTheWay':
    'Há arquivos não rastreados onde a troca escreveria. Mova ou apague estes arquivos antes:',
  'history.switch.refusal.elsewhere': 'Este branch está em uso em outro worktree.',
  'history.switch.refusal.filter':
    'Um arquivo que a troca escreve usa um filtro (como LFS) que o app não aplica.',
  'history.switch.refusal.symlink':
    'Um arquivo que a troca escreve é um link simbólico, que o app não escreve.',
  'history.switch.refusal.submodule':
    'A troca escreve um submódulo, que o app não escreve.',
  'history.switch.refusal.executable':
    'Um arquivo que a troca escreve é executável (100755) e core.filemode é true: o app não o escreve.',
  'history.switch.refusal.sparse': 'Há um sparse checkout, que o app não escreve.',
  'history.switch.refusal.configWrite':
    'O app não pode escrever o .git/config, de que um branch vindo de um remoto precisa para o rastreamento. Rode no terminal:',
  'history.switch.refusal.fileFolder':
    'Um caminho é arquivo de um lado e pasta do outro.',
  'history.switch.refusal.moved':
    'A pasta mudou entre a verificação e a escrita. Nada foi escrito.',
  'history.switch.refusal.other': 'O app não pode trocar aqui ({reason}).',
  'history.switch.fail.busy': 'Termine o gesto ou o salvamento atual e tente de novo.',
  'history.switch.fail.permission': 'A permissão de escrita não foi concedida.',
  'history.switch.fail.error': 'Não foi possível trocar. Nada foi alterado.',
  'history.switch.fail.invalid': 'O branch local {name} não pode ser criado.',
  'history.switch.fail.commit': 'Não foi possível commitar. Nada foi trocado.',
  'history.switch.retry': 'Tentar de novo',
  'history.switch.summary.none': 'O projeto não mudou',
  'history.switch.notice.switched': 'Agora em {branch}',
  'history.switch.notice.back': 'Voltar para {branch}',
  'history.switch.notice.missing':
    '{project} não existe em {branch}; o projeto foi fechado.',
  // BR4 store-agent keys
  'history.newBranch.fromBranch': 'Ponta de {name}',
  // BR4 picker keys
  'history.picker.label': 'Lista de branches',
  'history.picker.fetchNote': 'Até o último fetch',
  'history.picker.current': 'atual',
  'history.picker.merged': 'mesclada',
  'history.picker.empty': 'Nenhuma branch corresponde.',
  'history.picker.counts': '↑{ahead} ↓{behind}',
  'history.picker.countsTitle': '{ahead} só nesta branch, {behind} só na atual',
  'history.picker.menu': 'Ações de {name}',
  'history.picker.switch': 'Trocar para esta branch',
  'history.picker.newFrom': 'Nova branch a partir daqui…',
  'history.picker.mergeInto': 'Mesclar em {branch}…',
  'history.picker.copy': 'Copiar nome',
  'history.picker.onThis': 'Você está nesta branch',
  'history.picker.localExists': 'A branch local {name} existe: troque para ela',
  'history.picker.leaveReview': 'Saia da revisão primeiro',
  'history.picker.progress': 'Trocando para {branch}… {done} de {total} arquivos',
  'history.picker.open': 'Abrir a lista de branches ({name})',
  // BR5 delete keys
  'history.picker.delete': 'Apagar branch…',
  'history.picker.deleteCurrent': 'Troque para outra branch antes de apagar esta.',
  'history.delete.title': 'Apagar a branch {name}',
  'history.delete.plain':
    'Apagar a branch {name}? Todos os commits dela também estão em outra branch, então nenhum se perde.',
  'history.delete.danger':
    'Nenhuma outra branch tem os commits abaixo. Depois de apagar {name} eles não pertencem a nenhuma branch: Desfazer ou o hash da ponta é o único caminho de volta.',
  'history.delete.commits': 'Commits só em {name}',
  'history.delete.more': 'e mais {count}',
  'history.delete.moreUnknown':
    'e possivelmente mais: o histórico está cortado ou é longo demais para contar',
  'history.delete.tip': 'Ponta de {name}',
  'history.delete.copyTip': 'Copiar',
  'history.delete.tipCopied': 'Copiado',
  'history.delete.anyway': 'Apagar mesmo assim',
  'history.delete.confirm': 'Apagar',
  'history.delete.remote':
    'Isto não apaga a branch no remoto. Para apagá-la lá também, rode:',
  'history.delete.refusal.title': 'Não é possível apagar {branch}',
  'history.delete.refusal.copy': 'Apague pelo terminal:',
  'history.delete.refusal.current': 'Esta é a branch em que você está.',
  'history.delete.refusal.configWrite':
    'Este branch tem configurações no .git/config que o app não pode alterar. Rode no terminal:',
  'history.delete.refusal.other': 'O app não pode apagar aqui ({reason}).',
  'history.delete.fail.error': 'Não foi possível apagar. Nada foi alterado.',
  'history.delete.fail.missing': 'A branch não existe mais.',
  'history.delete.fail.changed':
    'A branch mudou desde que isto foi mostrado. Feche e abra Apagar branch de novo.',
  'history.delete.notice': 'Branch {branch} apagada (estava em {hash})',
  'history.delete.undo': 'Desfazer',
  'history.delete.undoFail.error': 'Não foi possível trazer a branch de volta.',
  'history.delete.undoFail.taken':
    'Já existe uma branch chamada {name}, então não dá para trazê-la de volta.',
  // E2: o aviso de versão restaurada e o aviso de restauração esperando revisão (etapa #5290)
  'history.restoredNotice.text':
    'Versão {hash} restaurada. As alterações dela ainda não foram commitadas.',
  'history.restoredNotice.commit': 'Commitar…',
  'history.restoreWaiting.text': 'Restauração de {hash} esperando revisão',
  'history.restoreWaiting.review': 'Revisar',
  'history.restoreWaiting.discard': 'Descartar',
  'history.restoreWaiting.discardTitle': 'Descartar esta proposta de restauração?',
  'history.restoreWaiting.discardBody': 'A pasta dela é removida do projeto.',
  'history.restoreWaiting.discardConfirm': 'Descartar',
  'history.restoreWaiting.discardFailed':
    'Não foi possível descartar a proposta de restauração.',
};
// portuguese-guard:end
