# Runner jobs: review on the phase diff, notice retry and coordinator merge — [Não lançado] (épico `epic/runner-review-merge`, PR #3751, MCP unchanged, schema v29 unchanged)

## Alterado

- Records opened with the epic; each phase adds its own item.

## Corrigido

- **Runner jobs (for those who run the workflow):** the runner's review now reads the phase diff in the worktree (`git -C /tmp/runner-wt/<job-id> diff origin/<epic>...HEAD`, saved as `review.diff` and checked) and never runs a `/code-review` skill call from the runner session's directory; a denied or undelivered notice reads the target again and is sent once more (then the "Aviso não entregue:" comment); and the runner no longer calls the merge endpoint: it waits for the coordinator's merge at `ci green` and ends with `merge not done: PR <n>` after 90 min without it.
