# Runner jobs: review on the phase diff, notice retry and coordinator merge — [Não lançado] (épico `epic/runner-review-merge`, PR #3751, MCP unchanged, schema v29 unchanged)

## Alterado

- Records opened with the epic; each phase adds its own item.

## Corrigido

- **Runner jobs (for those who run the workflow):** the runner's review now reads the phase diff in the worktree (`git -C /tmp/runner-wt/<job-id> diff origin/<epic>...HEAD`, saved as `review.diff` and checked) and never runs a `/code-review` skill call from the runner session's directory; a denied or undelivered notice reads the target again and is sent once more (then the "Aviso não entregue:" comment); and the runner no longer calls the merge endpoint: it waits for the coordinator's merge at `ci green` and ends with `merge not done: PR <n>` after 90 min without it.
- **Queue coordinator (for those who run the workflow):** at a runner's `ci green` notice the coordinator reads the PR (Reading CI and `mergeable_state`) and merges it into the epic in the same turn (a red or conflicting PR stays the runner's, and only a runner created after this epic's merge into `main` is merged this way); the `merge not done: PR <n>` note merges a green PR, closes the sub-issue and emits `done`; the hourly check also merges the green open PR of an overdue runner; and a runner whose PR was closed without a merge now ends `failed` at once (`PR closed without merge: PR <n>`) instead of waiting 90 min.
