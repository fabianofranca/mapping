#!/usr/bin/env bash
# Builds the git repository that script R65 (merge of mapping.json by entity, stage #3220) merges in,
# from the files of `tests/fixtures/git-merge/` (the shell and git only).
#
#   scripts/testing/merge-repo.sh <new-folder> [<fixture-folder>]
#
# The repository has one base commit and four branches, all on `projects/demo/mapping.json`:
#   main    ours: the base plus one commit with the "ours" file (the tag `ours` points at it);
#   theirs  conflicts with ours: both renamed one marking, both moved one rectangle, ours removed a
#           marking that theirs edited, ours edited a marking that theirs removed, both changed one
#           perspective, and theirs created a marking and renamed a layer (those merge on their own);
#   clean   touches only markings that ours did not touch, so it merges without a conflict;
#   newer   a copy of the base whose `schemaVersion` is higher than any app reads.
# The base commit already carries `.gitattributes` with `mapping.json merge=mapping`; the driver
# itself (`merge.mapping.driver`) is not configured: that is what `setup.sh` does in R65.1.
# The repository's own git config only gets an identity and `commit.gpgsign false`, so commits work.
set -euo pipefail

if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo "usage: $0 <new-folder> [<fixture-folder>]" >&2
  exit 2
fi
target="$1"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fixtures="$(cd "${2:-$here/../../tests/fixtures/git-merge}" && pwd)"
for name in base ours theirs clean newer; do
  [ -f "$fixtures/$name.json" ] || { echo "missing fixture: $fixtures/$name.json" >&2; exit 1; }
done
if [ -e "$target" ] && [ -n "$(ls -A "$target" 2>/dev/null)" ]; then
  echo "$target already exists and is not empty" >&2
  exit 1
fi

# A run from a git hook carries GIT_DIR and friends: they would point git at another repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX
# The user's own git config (hooks, autocrlf, templates) must not change the fixture commits.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

mkdir -p "$target"
cd "$target"
git init -q -b main
git config user.name "Mapping Test"
git config user.email "test@example.com"
git config commit.gpgsign false

file="projects/demo/mapping.json"
mkdir -p projects/demo
printf 'mapping.json merge=mapping\n' > .gitattributes
cp "$fixtures/base.json" "$file"
git add -A
git commit -q -m "base"

for branch in theirs clean newer; do
  git switch -q -c "$branch" main
  cp "$fixtures/$branch.json" "$file"
  git commit -q -a -m "$branch"
done

git switch -q main
cp "$fixtures/ours.json" "$file"
git commit -q -a -m "ours"
git tag ours
echo "repository ready in $(pwd): branches main (ours), theirs, clean and newer on $file"
