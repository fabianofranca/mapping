# Proposals record who decided each change (stage #4168) — [Não lançado] (épico `epic/review-deciders`, PR #5036, MCP 0.124.0, schema v30 unchanged)

## Adicionado

- The MCP shows who decided, applied and wrote each note: `get_proposal` rows gain `decidedBy` and `appliedBy` and its notes gain `by`; in `get_proposal_review` each `rejected` entry gains `decidedBy` and its notes and the general notes gain `by`. Each is `{ name, email }`, only when the file carries it; the MCP never writes it.
- The review records who decided, applied and wrote each note: every decision, batch decision, note, apply and quick accept carries the effective identity (`by`), and a Proposals row knows its deciders (`ProposalRow.deciders`). With no identity the review writes exactly as before.
- The review shows that person's face: "Accepted by …" / "Rejected by …" in the change popover (a merge proposal says "Theirs taken by …" / "Ours kept by …"), the closed line "Accepted on … by … · applied on … by …", a face next to ✓ ✕ in What changes, "Reviewed by" at the proposal level, the deciders' faces on each Proposals row and the author of each note. A proposal without `by` looks as before.
- Test script R121 ("Who decided: the reviewers' faces in the review", 12 steps, block 8) covers the review with two people, the raise to `formatVersion` 19, the faces, a rename, "Just read for now", the MCP fields and the refusal of a `by` by an older version; R4 and R5 now say their runs keep **Settings** › **Identity** empty so R4.20, R5.4c and R5.4d keep their `formatVersion`.

## Alterado

- The proposal `formatVersion` is 19 (`PROPOSAL_REVIEWERS_FORMAT_VERSION`): the optional `by` (`{ name, email }`) on a decision, an apply and a note, and the root `creationRule` marker. Only the app's review writes it, on its first write that carries a `by`; versions 1 to 18 still read, apply and revise as before, and a raised file applies as its old version did.
