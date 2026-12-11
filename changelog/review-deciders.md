# Proposals record who decided each change (stage #4168) — [Não lançado] (épico `epic/review-deciders`, PR #5036, MCP 0.124.0, schema v30 unchanged)

## Adicionado

## Alterado

- The proposal `formatVersion` is 19 (`PROPOSAL_REVIEWERS_FORMAT_VERSION`): the optional `by` (`{ name, email }`) on a decision, an apply and a note, and the root `creationRule` marker. Only the app's review writes it, on its first write that carries a `by`; versions 1 to 18 still read, apply and revise as before, and a raised file applies as its old version did.
