#!/usr/bin/env bash
# Builds the git repository that script R65 (merge of mapping.json by entity, stage #3220) merges in,
# from the files of `tests/fixtures/git-merge/` (the shell and git only).
#
#   scripts/testing/merge-repo.sh <new-folder> [<fixture-folder>]
#
# The repository has one base commit and four branches on `projects/demo/mapping.json`:
#   main    ours: the base plus one commit with the "ours" file (the tag `ours` points at it);
#   theirs  conflicts with ours: both renamed one marking, both moved one rectangle, ours removed a
#           marking that theirs edited, ours edited a marking that theirs removed, both changed one
#           perspective, and theirs created a marking and renamed a layer (those merge on their own);
#   clean   touches only markings that ours did not touch, so it merges without a conflict;
#   newer   a copy of the base whose `schemaVersion` is higher than any app reads.
# A second project, `projects/files`, holds one screen image and the `structure` library (copied from
# `tests/fixtures/structure/`, which the script reads and does not change): a panel with a tile in
# a slot. Ours replaced its image with `images/screen-ours.png` and raised the library to version 2;
# the branches below do not touch it, except the three that start with `files-`:
#   files-slot    theirs adds a tile in another slot of the panel (merges alone, with the library);
#   files-theirs  theirs replaces the image with `images/screen-theirs.png` and raises the library
#                 to version 3 with one changed type label (both replaced the image, both raised it);
#   files-image   only the image replaced (for `git merge-tree`, where no theirs commit is known).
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
structure="$here/../../tests/fixtures/structure"
for name in base ours theirs clean newer files-base files-lib files-ours files-slot files-theirs files-image; do
  [ -f "$fixtures/$name.json" ] || { echo "missing fixture: $fixtures/$name.json" >&2; exit 1; }
done
for name in files-screen files-screen-ours files-screen-theirs; do
  [ -f "$fixtures/$name.png" ] || { echo "missing fixture: $fixtures/$name.png" >&2; exit 1; }
done
for version in 1 2 3; do
  [ -f "$fixtures/files-structure-$version.spec.json" ] || { echo "missing fixture: $fixtures/files-structure-$version.spec.json" >&2; exit 1; }
done
[ -f "$structure/structure.spec.json" ] || { echo "missing library: $structure" >&2; exit 1; }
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
files="projects/files"
mkdir -p projects/demo

# `projects/files` at one library version (1, 2 or 3): its mapping.json, the screen image and `specs/structure/`.
files_library() {
  mkdir -p "$files/specs/structure/components"
  cp "$fixtures/files-structure-$1.spec.json" "$files/specs/structure/structure.spec.json"
  cp "$structure"/components/*.json "$files/specs/structure/components/"
}
printf 'mapping.json merge=mapping\n' > .gitattributes
cp "$fixtures/base.json" "$file"
mkdir -p "$files/images"
cp "$fixtures/files-base.json" "$files/mapping.json"
cp "$fixtures/files-screen.png" "$files/images/screen.png"
files_library 1
git add -A
git commit -q -m "base"

for branch in theirs clean newer; do
  git switch -q -c "$branch" main
  cp "$fixtures/$branch.json" "$file"
  git commit -q -a -m "$branch"
done

# The `files-*` branches change only `projects/files`. `files-slot` and `files-theirs` start at the base
# commit; `main` first raises the library to version 2 (the commit `files-lib`), and
# `files-image` starts there: a merge with no theirs commit (`git merge-tree`) can read a library only
# when ours holds the same version as the base, which is the case from that commit on.
git switch -q -c files-slot main
cp "$fixtures/files-slot.json" "$files/mapping.json"
git commit -q -a -m "files-slot"

git switch -q -c files-theirs main
cp "$fixtures/files-theirs.json" "$files/mapping.json"
git rm -q "$files/images/screen.png"
mkdir -p "$files/images"
cp "$fixtures/files-screen-theirs.png" "$files/images/screen-theirs.png"
files_library 3
git add -A
git commit -q -m "files-theirs"

git switch -q main
cp "$fixtures/files-lib.json" "$files/mapping.json"
files_library 2
git add -A
git commit -q -m "files-lib"

git switch -q -c files-image main
cp "$fixtures/files-image.json" "$files/mapping.json"
git rm -q "$files/images/screen.png"
mkdir -p "$files/images"
cp "$fixtures/files-screen-theirs.png" "$files/images/screen-theirs.png"
git add -A
git commit -q -m "files-image"

git switch -q main
cp "$fixtures/ours.json" "$file"
cp "$fixtures/files-ours.json" "$files/mapping.json"
git rm -q "$files/images/screen.png"
mkdir -p "$files/images"
cp "$fixtures/files-screen-ours.png" "$files/images/screen-ours.png"
files_library 2
git add -A
git commit -q -m "ours"
git tag ours
echo "repository ready in $(pwd): branches main (ours), theirs, clean, newer, files-slot, files-theirs and files-image on $file and $files/mapping.json"
