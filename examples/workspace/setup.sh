#!/usr/bin/env bash
# Brings the mappings folder to the version of an MCP release (mcp-v*): the server, the spec-author,
# watch-conversations and screen-builder skills (in .agents/ and in the link under .claude/), the AGENTS.md rules
# block, the conversation watcher (watch-comments.mjs) and this script.
# Usage: ./setup.sh [tag] [--no-self-update] [--libraries <ids|all>] [--libraries-replace <id>]
#        (the flags may come before or after the tag; any other --option exits 2 before anything is downloaded)
#        ./setup.sh                      latest stable release
#        ./setup.sh mcp-v0.5.0           a specific release
#        ./setup.sh mcp-v0.5.0-rc.1      release candidate of the epic
#        ./setup.sh mcp-snapshot-pr172   test build of a PR; goes away when the PR closes
#        ./setup.sh --libraries all      also install the official libraries (kotlin, material3-compose) into specializations/<id>/
#        ./setup.sh --libraries kotlin,material3-compose    the same, by id
#        ./setup.sh --libraries-replace kotlin    replace a copy you changed (the old one goes to .mapping-backup/); repeatable
# The "latest release" (releases/latest) is always the stable one: GitHub never picks a
# pre-release (rc or snapshot) as latest, so those only come in by explicit tag.
#
# How it works: downloads everything to a temporary folder, checks the sha256 of ALL the files and
# only then changes anything. If a hash differs, it exits with an error and nothing changes. If the
# release's setup.sh differs from this one, it replaces itself and runs again (once only);
# --no-self-update turns that off.
# --libraries and --libraries-replace ask the server just installed to copy its official libraries into
# specializations/<id>/ (especializacoes/ in an old workspace) and to record them in tools/libraries.json. Every later run
# updates the registered libraries whose files are still as installed and leaves a copy you changed alone, with a warning.
# A file the release does not publish (old release) is skipped with a warning; without the server,
# it is an error.
# If GitHub fails when downloading (5xx, 429 or no response), it retries twice and then uses the
# GitHub assets API (only curl and node, no token); the sha256 check is the same.
#
# Only for testing and for the tester (not part of normal use):
#   MAPPING_RELEASE_BASE   replaces the base URL of the whole release (accepts file://); turns off the second path
#   MAPPING_GITHUB_BASE    replaces https://github.com (the direct download of the release)
#   MAPPING_GITHUB_API     replaces https://api.github.com (the second path, through the assets API)
#   MAPPING_RAW_BASE       replaces https://raw.githubusercontent.com/fabianofranca/mapping/main
#   MAPPING_SETUP_UPDATED  =1 prevents a second self-update cycle (the script sets it)
#
# Touches: tools/mapping-mcp.js(.sha256), tools/mapping-signature.mjs(.sha256), .agents/skills/spec-author, .claude/skills/spec-author,
# .agents/skills/watch-conversations, .claude/skills/watch-conversations,
# .agents/skills/screen-builder, .claude/skills/screen-builder,
# tools/libraries.json and the official libraries under specializations/<id>/ (only the ones asked for, or already registered; a copy you
# changed is never overwritten without --libraries-replace, which keeps the old one in .mapping-backup/),
# watch-comments.mjs (in the root; overwritten by the release's version, no backup), setup.sh itself and the block between the mapping:begin/end markers of AGENTS.md (with a copy
# AGENTS.md.bak-YYYYMMDD-HHMMSS when the file changes), and, inside a git work tree only, the root .gitattributes
# (creates it or appends the line `mapping.json merge=mapping` once; no other line is rewritten) and the local git config
# of the repository (merge.mapping.name and merge.mapping.driver, the Mapping merge driver). Never changes or moves projetos/, especializacoes/,
# projects/ and specializations/ (it only creates the new-name folder of a pair when neither name exists), an existing CLAUDE.md (and does not create one), .mcp.json or the
# configs of the other clients.
set -euo pipefail
cd "$(dirname "$0")"

REPO="fabianofranca/mapping"
GITHUB_BASE="${MAPPING_GITHUB_BASE:-https://github.com}"
GITHUB_API="${MAPPING_GITHUB_API:-https://api.github.com}"
# The begin marker keeps its original Portuguese wording: workspaces already carry it and the line is matched exactly.
BEGIN='<!-- mapping:begin (gerenciado pelo setup.sh; não edite entre estas linhas) -->'
END='<!-- mapping:end -->'
SELF="$PWD/$(basename "$0")"

usage_error() { echo "Error: $*" >&2; exit 2; }

TAG=""
SELF_UPDATE=1
LIBRARIES_ASKED=""     # comma-separated ids from --libraries (may repeat)
LIBRARIES_REPLACE=""   # ids from --libraries-replace, one per line
WANT_VALUE=""          # the option waiting for its value
for arg in "$@"; do
  if [ -n "$WANT_VALUE" ]; then
    case "$arg" in
      --*) usage_error "$WANT_VALUE needs a value" ;;
    esac
    case "$WANT_VALUE" in
      --libraries) LIBRARIES_ASKED="${LIBRARIES_ASKED:+$LIBRARIES_ASKED,}$arg" ;;
      --libraries-replace)
        [ "$arg" != all ] || arg=$'kotlin\nmaterial3-compose'
        LIBRARIES_REPLACE="${LIBRARIES_REPLACE:+$LIBRARIES_REPLACE$'\n'}$arg" ;;
    esac
    WANT_VALUE=""
    continue
  fi
  case "$arg" in
    --no-self-update) SELF_UPDATE=0 ;;
    --libraries | --libraries-replace) WANT_VALUE="$arg" ;;
    --*) usage_error "unknown option: $arg (usage: ./setup.sh [tag] [--no-self-update] [--libraries <ids|all>] [--libraries-replace <id>])" ;;
    *) TAG="$arg" ;;
  esac
done
[ -z "$WANT_VALUE" ] || usage_error "$WANT_VALUE needs a value"

# The second path (assets API) only applies when the base is GitHub: with MAPPING_RELEASE_BASE it is turned off.
SECOND_PATH=0
if [ -n "${MAPPING_RELEASE_BASE:-}" ]; then
  RELEASE_BASE="$MAPPING_RELEASE_BASE"
elif [ -n "$TAG" ]; then
  RELEASE_BASE="$GITHUB_BASE/$REPO/releases/download/$TAG"
  SECOND_PATH=1
else
  RELEASE_BASE="$GITHUB_BASE/$REPO/releases/latest/download"
  SECOND_PATH=1
fi
RAW_BASE="${MAPPING_RAW_BASE:-https://raw.githubusercontent.com/$REPO/main}"

TMP=""
SKILL_FROM=""
AGENTS_SUMMARY=""
WATCHER_SUMMARY=""
WATCH_SKILL_SUMMARY=""
SCREEN_SKILL_SUMMARY=""
EXTRACTOR_SUMMARY=""
MERGE_SUMMARY=""
MERGE_CHANGED=0
HAVE_SETUP=0
HAVE_BLOCK=0
HAVE_WATCHER=0
HAVE_WATCH_SKILL=0
HAVE_SCREEN_SKILL=0
HAVE_EXTRACTOR=0
# Download state (see `download` and `fetch_file`): HTTP code, curl stderr and failure class.
DL_CODE=""
DL_ERR=""
DL_CLASS=""
FETCH_MSG=""
FETCH_CLASS=""
API_JSON=""    # "" = not read yet; "ok" = in $TMP/release.json; "failed" = no point trying again
API_FAIL=""
SECOND_WARNED=0
FIRST_CODE=""

warn() { echo "Warning: $*" >&2; }
die() { echo "Error: $*" >&2; exit 1; }
cleanup() { [ -z "$TMP" ] || rm -rf "$TMP"; }

# --- download and check --------------------------------------------------------------------------

hash_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

# Downloads $1 to $2 (extra curl arguments in "${@:3}"). No -f: a 404 and a 504 are not confused with
# a network failure. Sets DL_CODE (HTTP, or 000 with no response), DL_ERR (curl's stderr on one line)
# and DL_CLASS: ok | missing (404) | down (5xx and 429) | net (no response) | other. Only 2xx is
# success; in the other cases the partial file is deleted.
download() {
  local url="$1" dest="$2" rc=0 errfile="$TMP/curl.err"
  DL_CODE="$(curl -sS -L --retry 2 --retry-delay 1 --connect-timeout 10 -o "$dest" -w '%{http_code}' \
    "${@:3}" "$url" 2>"$errfile")" || rc=$?
  DL_ERR="$(tr '\n' ' ' <"$errfile" | sed 's/ *$//')"
  rm -f "$errfile"
  [ -n "$DL_CODE" ] || DL_CODE=000
  case "$url" in
    file://*) # no HTTP: curl gives 000 on success and 37 when the file does not exist
      if [ "$rc" = 0 ]; then DL_CODE=200; elif [ "$rc" = 37 ]; then DL_CODE=404; rc=0; fi ;;
  esac
  if [ "$rc" = 0 ]; then
    case "$DL_CODE" in
      2??) DL_CLASS=ok ;;
      404) DL_CLASS=missing ;;
      429 | 5??) DL_CLASS=down ;;
      *) DL_CLASS=other ;;
    esac
  else
    case "$DL_CODE" in 429 | 5??) DL_CLASS=down ;; *) DL_CLASS=net ;; esac
  fi
  [ "$DL_CLASS" = ok ] || rm -f "$dest"
  [ "$DL_CLASS" = ok ]
}

host_of() { local h="${1#*://}"; echo "${h%%/*}"; }

# Failure message of the last `download`: $1 = file, $2 = URL, $3 = who should have shipped it.
failure_message() {
  case "$DL_CLASS" in
    missing)
      echo "$3 does not include $1 (HTTP 404). Check the tag at https://github.com/$REPO/releases." ;;
    down)
      echo "GitHub did not respond (HTTP $DL_CODE) when downloading $1 from $2. Try again in a few minutes.${API_FAIL:+ $API_FAIL}" ;;
    net)
      echo "no response from $(host_of "$2") when downloading $1: ${DL_ERR:-network error}. Check the network.${API_FAIL:+ $API_FAIL}" ;;
    *)
      echo "HTTP $DL_CODE when downloading $1 from $2.${API_FAIL:+ $API_FAIL}" ;;
  esac
}

# --- second path: assets API ---------------------------------------------------------------

# Reads the release JSON once per run (API_JSON); remembers the failure for the following calls.
api_release_json() {
  [ "$API_JSON" != ok ] || return 0
  [ "$API_JSON" != failed ] || return 1
  local url="$GITHUB_API/repos/$REPO/releases/latest"
  [ -z "$TAG" ] || url="$GITHUB_API/repos/$REPO/releases/tags/$TAG"
  if download "$url" "$TMP/release.json" -H 'Accept: application/vnd.github+json'; then
    API_JSON=ok
    return 0
  fi
  API_JSON=failed
  if [ "$DL_CLASS" = net ]; then
    API_FAIL="The assets API did not respond either (${DL_ERR:-network error})."
  else
    API_FAIL="The assets API failed too (HTTP $DL_CODE)."
  fi
  return 1
}

# Id of the asset named $1 in the release JSON (empty if the release does not include it).
asset_id() {
  node -e 'const fs = require("fs");
const release = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const asset = (release.assets || []).find((a) => a.name === process.argv[2]);
if (asset) process.stdout.write(String(asset.id));' "$TMP/release.json" "$1"
}

# Downloads $1 through the assets API to $TMP/$1. Returns 1 and sets FETCH_CLASS/FETCH_MSG on failure.
fetch_via_api() {
  local name="$1" id
  api_release_json || return 1
  id="$(asset_id "$name")"
  if [ -z "$id" ]; then
    FETCH_CLASS=missing
    DL_CLASS=missing
    FETCH_MSG="release ${TAG:-latest} does not include $name (HTTP 404). Check the tag at https://github.com/$REPO/releases."
    return 1
  fi
  if [ "$SECOND_WARNED" = 0 ]; then
    warn "direct download failed (HTTP $FIRST_CODE); using the GitHub assets API."
    SECOND_WARNED=1
  fi
  download "$GITHUB_API/repos/$REPO/releases/assets/$id" "$TMP/$name" -H 'Accept: application/octet-stream' && return 0
  API_FAIL="The assets API failed too (HTTP $DL_CODE)."
  return 1
}

# Downloads file $1 of the release to $TMP/$1; on 5xx, 429 or no response, tries the assets API (only
# when the base is GitHub). If it fails, FETCH_CLASS and FETCH_MSG say why.
fetch_file() {
  local name="$1" url="$RELEASE_BASE/$1"
  API_FAIL=""
  FETCH_CLASS="" FETCH_MSG=""
  if download "$url" "$TMP/$name"; then return 0; fi
  FIRST_CODE="$DL_CODE"
  if [ "$SECOND_PATH" = 1 ] && { [ "$DL_CLASS" = down ] || [ "$DL_CLASS" = net ]; }; then
    local direct_class="$DL_CLASS" direct_err="$DL_ERR"
    if fetch_via_api "$name"; then return 0; fi
    if [ -z "$FETCH_CLASS" ]; then
      DL_CLASS="$direct_class" DL_CODE="$FIRST_CODE" DL_ERR="$direct_err"
    fi
  fi
  FETCH_CLASS="$DL_CLASS"
  if [ -z "$FETCH_MSG" ]; then FETCH_MSG="$(failure_message "$name" "$url" "release ${TAG:-latest}")"; fi
  return 1
}

# Downloads $1 (and $1.sha256) of the release to $TMP; fails (FETCH_CLASS/FETCH_MSG) if either does not arrive.
fetch_with_hash() {
  fetch_file "$1" && fetch_file "$1.sha256"
}

# Downloads an optional file of the release; returns 1 (with a warning) if the release does not
# publish it. Any other failure (GitHub down, no network) is an error: it is not confused with an old release.
fetch_optional() {
  if fetch_with_hash "$1"; then return 0; fi
  [ "$FETCH_CLASS" = missing ] || die "$FETCH_MSG"
  warn "release (${TAG:-latest}) does not include $1 (old release) (HTTP 404)."
  return 1
}

# Checks the hash of $TMP/$1 against the first field of $TMP/$1.sha256.
verify() {
  local expected actual
  expected="$(awk '{print $1; exit}' "$TMP/$1.sha256")"
  actual="$(hash_of "$TMP/$1")"
  [ -n "$expected" ] && [ "$expected" = "$actual" ] ||
    die "sha256 of $1 does not match (expected ${expected:-empty}, got $actual). Nothing was changed."
}

download_all() {
  if [ -n "${MAPPING_RELEASE_BASE:-}" ]; then
    echo "Downloading from $RELEASE_BASE..."
  else
    echo "Downloading from release ${TAG:-latest}..."
  fi
  fetch_with_hash mapping-mcp.js || die "$FETCH_MSG"
  if fetch_optional setup.sh; then HAVE_SETUP=1; fi
  if fetch_optional AGENTS.mapping.md; then HAVE_BLOCK=1; fi
  if fetch_optional watch-comments.mjs; then HAVE_WATCHER=1; fi
  if fetch_optional watch-conversations.SKILL.md; then HAVE_WATCH_SKILL=1; fi
  if fetch_optional screen-builder.SKILL.md; then HAVE_SCREEN_SKILL=1; fi
  if fetch_optional mapping-signature.mjs; then HAVE_EXTRACTOR=1; fi
  if fetch_optional SKILL.md; then
    SKILL_FROM="release ${TAG:-latest}"
  else
    warn "using the skill from main."
    local url="$RAW_BASE/.agents/skills/spec-author/SKILL.md"
    download "$url" "$TMP/SKILL.md" || die "$(failure_message SKILL.md "$url" "a main")"
    SKILL_FROM="main (old release)"
  fi
}

verify_all() {
  verify mapping-mcp.js
  [ "$HAVE_SETUP" = 0 ] || verify setup.sh
  [ "$HAVE_BLOCK" = 0 ] || verify AGENTS.mapping.md
  [ "$HAVE_WATCHER" = 0 ] || verify watch-comments.mjs
  [ "$HAVE_WATCH_SKILL" = 0 ] || verify watch-conversations.SKILL.md
  [ "$HAVE_SCREEN_SKILL" = 0 ] || verify screen-builder.SKILL.md
  [ "$HAVE_EXTRACTOR" = 0 ] || verify mapping-signature.mjs
  [ "$SKILL_FROM" = "main (old release)" ] || verify SKILL.md
}

# --- self-update ----------------------------------------------------------------------------

# Replaces this script with the release one and runs again, once only.
self_update() {
  if [ "$HAVE_SETUP" = 0 ]; then
    warn "continuing with the current setup.sh."
    return 0
  fi
  [ "$SELF_UPDATE" = 1 ] && [ "${MAPPING_SETUP_UPDATED:-}" != 1 ] || return 0
  ! cmp -s "$TMP/setup.sh" "$SELF" || return 0
  cp "$TMP/setup.sh" "$SELF.new"
  chmod +x "$SELF.new"
  mv -f "$SELF.new" "$SELF"
  echo "setup.sh updated; running again."
  cleanup
  trap - EXIT
  MAPPING_SETUP_UPDATED=1 exec "$SELF" "$@"
}

# --- server and skill ---------------------------------------------------------------------------

install_server() {
  mkdir -p tools
  # Copy to a temporary name and rename, so an interrupted run never leaves a half-written server.
  cp "$TMP/mapping-mcp.js" tools/mapping-mcp.js.new
  mv -f tools/mapping-mcp.js.new tools/mapping-mcp.js
  cp "$TMP/mapping-mcp.js.sha256" tools/mapping-mcp.js.sha256.new
  mv -f tools/mapping-mcp.js.sha256.new tools/mapping-mcp.js.sha256
}

# Copies $2 to .agents/skills/$1/SKILL.md and keeps .claude/skills/$1 pointing at it.
install_skill_copy() {
  local name="$1" from="$2"
  mkdir -p ".agents/skills/$name" .claude/skills
  cp "$from" ".agents/skills/$name/SKILL.md"
  if [ -L ".claude/skills/$name" ]; then
    return 0 # link (even a broken one): already points to the canonical copy
  elif [ -d ".claude/skills/$name" ]; then
    rm -rf ".claude/skills/$name"
    cp -R ".agents/skills/$name" ".claude/skills/$name"
  elif [ ! -e ".claude/skills/$name" ]; then
    # Link to the canonical copy; where links do not exist (some Windows), a copy.
    ln -s "../../.agents/skills/$name" ".claude/skills/$name" 2>/dev/null ||
      cp -R ".agents/skills/$name" ".claude/skills/$name"
  fi
}

install_skill() { install_skill_copy spec-author "$TMP/SKILL.md"; }

# Same rules as spec-author; a release without the file leaves whatever is there untouched.
install_watch_skill() {
  local canonical=.agents/skills/watch-conversations/SKILL.md
  if [ "$HAVE_WATCH_SKILL" = 0 ]; then
    WATCH_SKILL_SUMMARY="not updated (release without the skill)"
    return 0
  elif [ ! -f "$canonical" ]; then
    WATCH_SKILL_SUMMARY="installed"
  elif cmp -s "$TMP/watch-conversations.SKILL.md" "$canonical"; then
    WATCH_SKILL_SUMMARY="no change"
  else
    WATCH_SKILL_SUMMARY="updated"
  fi
  install_skill_copy watch-conversations "$TMP/watch-conversations.SKILL.md"
}

# Same rules as spec-author; a release without the file leaves whatever is there untouched.
install_screen_skill() {
  local canonical=.agents/skills/screen-builder/SKILL.md
  if [ "$HAVE_SCREEN_SKILL" = 0 ]; then
    SCREEN_SKILL_SUMMARY="not updated (release without the skill)"
    return 0
  elif [ ! -f "$canonical" ]; then
    SCREEN_SKILL_SUMMARY="installed"
  elif cmp -s "$TMP/screen-builder.SKILL.md" "$canonical"; then
    SCREEN_SKILL_SUMMARY="no change"
  else
    SCREEN_SKILL_SUMMARY="updated"
  fi
  install_skill_copy screen-builder "$TMP/screen-builder.SKILL.md"
}

# --- conversation watcher -----------------------------------------------------------------------

# Managed file, like the server: overwritten by the release version, no backup.
install_watcher() {
  if [ "$HAVE_WATCHER" = 0 ]; then
    WATCHER_SUMMARY="not updated (release without the watcher)"
  elif [ ! -f watch-comments.mjs ]; then
    WATCHER_SUMMARY="installed"
  elif cmp -s "$TMP/watch-comments.mjs" watch-comments.mjs; then
    WATCHER_SUMMARY="no change"
    return 0
  else
    WATCHER_SUMMARY="updated"
  fi
  [ "$HAVE_WATCHER" = 0 ] || cp "$TMP/watch-comments.mjs" watch-comments.mjs
}

# --- signature extractor --------------------------------------------------------------------

# Managed file in tools/, like the server: overwritten by the release version, no backup.
install_extractor() {
  if [ "$HAVE_EXTRACTOR" = 0 ]; then
    EXTRACTOR_SUMMARY="not updated (release without the extractor)"
    return 0
  elif [ ! -f tools/mapping-signature.mjs ]; then
    EXTRACTOR_SUMMARY="installed"
  elif cmp -s "$TMP/mapping-signature.mjs" tools/mapping-signature.mjs; then
    EXTRACTOR_SUMMARY="no change"
  else
    EXTRACTOR_SUMMARY="updated"
  fi
  mkdir -p tools
  cp "$TMP/mapping-signature.mjs" tools/mapping-signature.mjs
  cp "$TMP/mapping-signature.mjs.sha256" tools/mapping-signature.mjs.sha256
}

# --- official libraries ------------------------------------------------------------------------

# Adds the ids of $1 (one per line) to LIBRARIES_WANTED, without repeats; the token "all" stands for kotlin and material3-compose.
want_libraries() {
  local id
  while IFS= read -r id; do
    case "$id" in
      "") continue ;;
      all) want_libraries $'kotlin\nmaterial3-compose'; continue ;;
    esac
    case "$LIBRARIES_WANTED" in *$'\n'"$id"$'\n'*) continue ;; esac
    LIBRARIES_WANTED="$LIBRARIES_WANTED$id"$'\n'
  done <<<"$1"
}

# Prints "outcome|version|from|backup|changed..." for the JSON line the server printed.
library_fields() {
  printf '%s' "$1" | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const r = JSON.parse(s);
      console.log([r.outcome, r.version, r.from ?? "", r.backup ?? "", (r.changed ?? []).join(" ")].join("|"));
    });'
}

# Asks the server just installed to install (or update) one library; adds to LIBRARIES_PARTS.
install_one_library() {
  local id="$1" folder="$2" args line fields outcome version from backup changed err
  args=(--install-library "$id" "$folder" --registry tools/libraries.json)
  case $'\n'"$LIBRARIES_REPLACE"$'\n' in *$'\n'"$id"$'\n'*) args+=(--replace) ;; esac
  if ! line="$(node tools/mapping-mcp.js "${args[@]}" 2>"$TMP/library.err")"; then
    err="$(tr '\n' ' ' <"$TMP/library.err")"
    warn "library $id not installed: ${err:-the server refused it}"
    LIBRARIES_PARTS="${LIBRARIES_PARTS:+$LIBRARIES_PARTS; }$id refused"
    LIBRARIES_FAILED=1
    return 0
  fi
  fields="$(library_fields "$line")" || { warn "library $id: unexpected answer from the server."; LIBRARIES_FAILED=1; return 0; }
  IFS='|' read -r outcome version from backup changed <<<"$fields"
  LIBRARIES_PARTS="${LIBRARIES_PARTS:+$LIBRARIES_PARTS; }$id $outcome (v$version)"
  case "$outcome" in
    kept-modified)
      if [ -n "$changed" ]; then
        warn "$folder/$id has local changes ($changed) and was not updated. To replace it with the release's copy (the old one goes to .mapping-backup/): ./setup.sh --libraries-replace $id"
      else
        warn "$folder/$id is not registered in tools/libraries.json, so it is treated as yours and was not updated. To replace it with the release's copy (the old one goes to .mapping-backup/): ./setup.sh --libraries-replace $id"
      fi ;;
    kept-newer)
      warn "$folder/$id is newer (v${from:-?}) than the one in this server (v$version) and was left alone. To go back to the server's copy: ./setup.sh --libraries-replace $id" ;;
    replaced)
      [ -z "$backup" ] || echo "Library $id: the old copy is in $backup" ;;
  esac
}

# Runs after the server and the extractor (it needs the checked server). The folder follows the rule of ensure_folders.
install_libraries() {
  local folder=specializations id registered=""
  [ ! -e especializacoes ] || [ -e specializations ] || folder=especializacoes
  LIBRARIES_PARTS=""
  LIBRARIES_WANTED=$'\n'
  if [ -f tools/libraries.json ]; then
    if registered="$(node tools/mapping-mcp.js --registered-libraries tools/libraries.json)"; then
      want_libraries "$registered"
    else
      warn "tools/libraries.json could not be read; the registered libraries were not updated."
      LIBRARIES_FAILED=1
    fi
  fi
  want_libraries "${LIBRARIES_ASKED//,/$'\n'}"
  want_libraries "$LIBRARIES_REPLACE"
  if [ "$LIBRARIES_WANTED" = $'\n' ]; then
    LIBRARIES_SUMMARY="none"
    [ "$LIBRARIES_FAILED" = 0 ] || LIBRARIES_SUMMARY="not updated"
    return 0
  fi
  mkdir -p "$folder"
  while IFS= read -r id; do
    [ -z "$id" ] || install_one_library "$id" "$folder"
  done <<<"$LIBRARIES_WANTED"
  LIBRARIES_SUMMARY="$LIBRARIES_PARTS"
}

# --- AGENTS.md block -------------------------------------------------------------------------

# Number of the first line of AGENTS.md that is exactly $1 (empty if there is none).
line_of() { awk -v m="$1" '$0 == m { print NR; exit }' AGENTS.md; }
count_of() { awk -v m="$1" '$0 == m { n++ } END { print n + 0 }' AGENTS.md; }

# # and ## headings outside ``` fences, one per line.
headings() {
  awk '/^```/ { fence = !fence; next } !fence && /^##? / { print }' AGENTS.md
}

# The headings of the old skeleton (no markers), in Portuguese as it was published: they are only
# used to recognize an AGENTS.md of that skeleton and migrate it. Do not translate them.
OLD_HEADINGS='# Mapeamentos
## Para que servem estes mapeamentos
## Estrutura
## Servidor MCP `mapping`
## Regras
## Skill `spec-author`
## Fluxo típico'

backup_agents() { cp AGENTS.md "AGENTS.md.bak-$(date +%Y%m%d-%H%M%S)"; }

create_agents() {
  {
    printf '# Mappings\n\n## What these mappings are for\n\n'
    cat <<'COMMENT'
<!-- Fill in: the goal of whoever maintains this folder. E.g.: "document the screens of app X, link each
component to its Android/iOS instantiation code and write the screens in the solution from the markings". This is what the
MCP server cannot tell: it explains the mechanism, not the purpose. -->

COMMENT
    cat "$TMP/AGENTS.mapping.md"
  } >"$TMP/AGENTS.new"
  mv "$TMP/AGENTS.new" AGENTS.md
  AGENTS_SUMMARY="created"
}

# Replaces only the part between the markers (including them) with the new block.
update_block() {
  local b e
  b="$(line_of "$BEGIN")"
  e="$(line_of "$END")"
  {
    head -n $((b - 1)) AGENTS.md
    cat "$TMP/AGENTS.mapping.md"
    tail -n +$((e + 1)) AGENTS.md
  } >"$TMP/AGENTS.new"
  if cmp -s "$TMP/AGENTS.new" AGENTS.md; then
    AGENTS_SUMMARY="no change"
    return 0
  fi
  backup_agents
  mv "$TMP/AGENTS.new" AGENTS.md
  AGENTS_SUMMARY="updated"
}

# Old skeleton (no markers): keeps only "Para que servem" and puts the block in place of the rest.
migrate_old_agents() {
  local s e
  s="$(line_of '## Para que servem estes mapeamentos')"
  e="$(line_of '## Estrutura')"
  {
    printf '# Mappings\n\n'
    # sed (and not `tail | head`): with pipefail, head closing the pipe before tail finished gave SIGPIPE (141).
    sed -n "${s},$((e - 1))p" AGENTS.md
    cat "$TMP/AGENTS.mapping.md"
  } >"$TMP/AGENTS.new"
  backup_agents
  mv "$TMP/AGENTS.new" AGENTS.md
  AGENTS_SUMMARY="migrated"
}

append_block() {
  {
    cat AGENTS.md
    printf '\n'
    cat "$TMP/AGENTS.mapping.md"
  } >"$TMP/AGENTS.new"
  backup_agents
  mv "$TMP/AGENTS.new" AGENTS.md
  warn "review AGENTS.md: the old Mapping sections may have ended up duplicated."
  AGENTS_SUMMARY="not recognized: block appended at the end"
}

update_agents() {
  if [ "$HAVE_BLOCK" = 0 ]; then
    AGENTS_SUMMARY="not updated (release without the block)"
    return 0
  fi
  if [ ! -f AGENTS.md ]; then
    create_agents
    return 0
  fi
  local begins ends
  begins="$(count_of "$BEGIN")"
  ends="$(count_of "$END")"
  if [ "$begins" = 0 ] && [ "$ends" = 0 ]; then
    if [ "$(headings)" = "$OLD_HEADINGS" ]; then migrate_old_agents; else append_block; fi
  elif [ "$begins" = 1 ] && [ "$ends" = 1 ] && [ "$(line_of "$BEGIN")" -lt "$(line_of "$END")" ]; then
    update_block
  else
    warn "AGENTS.md has broken mapping:begin/end markers; I did not change the file."
    AGENTS_SUMMARY="broken markers: not changed"
  fi
}

# Each folder pair is checked on its own: neither name exists -> creates the English one; the old
# Portuguese one exists -> creates nothing and moves nothing. One warning when an old name exists.
ensure_folders() {
  local old_found=0 pair old new
  for pair in "projetos:projects" "especializacoes:specializations"; do
    old="${pair%%:*}"; new="${pair##*:}"
    if [ -e "$old" ]; then old_found=1
    elif [ ! -e "$new" ]; then mkdir -p "$new"; fi
  done
  if [ "$old_found" = 1 ]; then
    warn "this workspace uses projetos/ (or especializacoes/); to rename, see \"Renaming the folders\" in README.md"
  fi
}

# Registers the Mapping merge driver (`mapping.json merge=mapping`) inside a git work tree:
# the line in the root .gitattributes (created, or appended once; other lines are never rewritten)
# and the local git config. Outside git it does nothing. The step is best effort: a file or config
# that cannot be written leaves a summary line, never a half-finished setup.
write_merge_driver() {
  local line='mapping.json merge=mapping' name='Mapping project merge' script driver prefix
  prefix="$(git rev-parse --show-prefix)" || return 1
  script="${prefix}tools/mapping-mcp.js"
  # git runs the driver through a shell: a path with a space or a quote needs quotes.
  case "$script" in
    *[!A-Za-z0-9_./-]*) script="'$(printf '%s' "$script" | sed "s/'/'\\\\''/g")'" ;;
  esac
  driver="node $script --merge-driver %O %A %B %P"
  if ! grep -qxF "$line" .gitattributes 2>/dev/null; then
    # A last line without a newline gets one first, so the new line never joins it.
    if [ -s .gitattributes ] && [ -n "$(tail -c 1 .gitattributes)" ]; then printf '\n' >>.gitattributes || return 1; fi
    printf '%s\n' "$line" >>.gitattributes || return 1
    MERGE_CHANGED=1
  fi
  if [ "$(git config --local --get merge.mapping.name 2>/dev/null || true)" != "$name" ]; then
    git config --local merge.mapping.name "$name" || return 1
    MERGE_CHANGED=1
  fi
  if [ "$(git config --local --get merge.mapping.driver 2>/dev/null || true)" != "$driver" ]; then
    git config --local merge.mapping.driver "$driver" || return 1
    MERGE_CHANGED=1
  fi
}

install_merge_driver() {
  if [ "$(git rev-parse --is-inside-work-tree 2>/dev/null || true)" != "true" ]; then
    MERGE_SUMMARY="skipped (not a git repository)"
    return 0
  fi
  MERGE_CHANGED=0
  if ! write_merge_driver; then
    warn "could not write .gitattributes or the git config; the merge driver is not installed."
    MERGE_SUMMARY="skipped (could not write .gitattributes or the git config)"
  elif [ "$MERGE_CHANGED" = 1 ]; then
    MERGE_SUMMARY="installed"
  else
    MERGE_SUMMARY="no change"
  fi
}

# --- main ----------------------------------------------------------------------------------

main() {
  LIBRARIES_FAILED=0
  TMP="$(mktemp -d ./.mapping-setup.XXXXXX)"
  trap cleanup EXIT
  download_all
  verify_all
  self_update "$@"
  ensure_folders
  install_server
  install_skill
  install_watch_skill
  install_screen_skill
  install_watcher
  install_extractor
  install_libraries
  install_merge_driver
  update_agents
  echo "Server: $(node tools/mapping-mcp.js --version)"
  echo "Skill: $SKILL_FROM"
  echo "Watch skill: $WATCH_SKILL_SUMMARY"
  echo "Screen skill: $SCREEN_SKILL_SUMMARY"
  echo "AGENTS.md: $AGENTS_SUMMARY"
  echo "Watcher: $WATCHER_SUMMARY"
  echo "Extractor: $EXTRACTOR_SUMMARY"
  echo "Libraries: $LIBRARIES_SUMMARY"
  echo "Merge driver: $MERGE_SUMMARY"
  [ "$LIBRARIES_FAILED" = 0 ] || die "some libraries were not installed or updated (see the warnings above); everything else was done."
  echo "Done. Open this folder in the agent and approve the 'mapping' server; fill in 'What these mappings are for' in AGENTS.md."
}

main "$@"
