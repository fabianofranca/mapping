# Helpers of the test script R146 (docs/TESTING.md): the projects under `$W146/ws/projects` and the functions its steps call.
# Source it with REPO (the built clone under test) and W146 (a work folder of its own, outside any git work tree) set.
rm -rf "${W146:?}"; mkdir -p "$W146/ws/projects" "$W146/ws/scratch" "$W146/shots" "$W146/v24"
export PRJ="$W146/ws/projects" OLD=2c99fc97f2b39f462de8a6ea7558bf5ae45507d9
(cd "$REPO" && npm run build:mcp > /dev/null)
export MAPPING_MCP_ARGS="[\"$REPO/dist-mcp/mapping-mcp.js\",\"--root\",\"projects\",\"--scratch\",\"scratch\"]"
call() { (cd "$W146/ws" && WS="$W146/ws" IMGDIR="$W146/shots" node "$REPO/scripts/testing/mcp-stdio-client.mjs" "$W146/call.json" 2> "$W146/err.txt"); }
mcp() { printf '[{"name":"%s","args":%s}]' "$1" "$2" > "$W146/call.json"; call | sed "1,/^=== $1\$/d" | jq -r '.[0]' | jq -c .; }
mcpi() { printf '[{"name":"%s","args":%s,"save":"%s"}]' "$1" "$2" "$3" > "$W146/call.json"; call | sed "1,/^=== $1\$/d" | jq -r '.[0]' | jq -c .; }
px() { convert "$W146/shots/$1" -format '%[hex:p{'"$2"','"$3"'}]\n' info:; }
inks() { convert "$W146/shots/$1" -crop "$2" +repage txt:- | grep -o '#[0-9A-F]\{8\}' | sort | uniq -c | sort -rn | head -2 | awk '{printf "%s %s; ", $2, $1} END {print ""}'; }
run_of() { convert "$W146/shots/$1" -crop "360x1+0+$2" +repage txt:- | grep -c '#6750A4FF'; }
last_proposal() { ls -t "$PRJ/$1"/proposals/*/proposal.json | head -1; }
plan_rects() { mcp plan_changes "$(jq -c --arg p "$1" '{project:$p,operations:.}' "$2")" | jq -c '[.valid,([.warnings[]?]|length)]'
  mcp propose_changes "$(jq -c --arg p "$1" '{project:$p,title:"R146",operations:.}' "$2")" > /dev/null
  jq -c '[.changes[]|select(.entity=="marking" and .kind=="create")|.to.rect|[.x,.y,.width,.height]]' "$(last_proposal "$1")"; }
apply() { node "$REPO/scripts/testing/applied-project.mjs" --library "$1" --spec "$2" --out "$PRJ/$3" ${4:+--batch "$4"} > /dev/null; }
M3="$REPO/libraries/material3-compose"; S=material3-compose.spec.json
cp -r "$M3" "$PRJ/m3lib"; cp -r "$M3" "$PRJ/fmt6"
jq '.formatVersion=6' "$M3/components/top-app-bar.json" > "$PRJ/fmt6/components/top-app-bar.json"
git -C "$REPO" cat-file -e "$OLD^{commit}" 2>/dev/null || git -C "$REPO" fetch --depth=1 origin "$OLD"
git -C "$REPO" archive "$OLD" libraries/material3-compose | tar -x -C "$W146/v24"
cat > "$W146/old-ops.json" <<'JSON'
[{"op":"add_container","as":"$s","name":"Home","width":412,"height":1400,"background":"#FFFFFF"},
 {"op":"create_tree","container":"$s","tree":{"type":"material3-compose/column","values":{"width":"fill","height":"fill"},"children":[
  {"type":"material3-compose/tabs","values":{"items":[{"label":"Feed","selected":"true"},{"label":"Saved","selected":"false"}]}},
  {"type":"material3-compose/segmented-button","values":{"options":[{"label":"Day","selected":"true"},{"label":"Week","selected":"false"}]}},
  {"type":"material3-compose/dropdown-menu","values":{"style":"exposed","label":"City","value":"Recife","items":[{"text":"Recife","selected":"true"},{"text":"Olinda"}]}},
  {"type":"material3-compose/bottom-sheet","values":{"title":"Share","items":[{"label":"Copy link","icon":"link"},{"label":"Print","icon":"print"}]}},
  {"type":"material3-compose/carousel","values":{"items":[{"image":"one.png","label":"One"},{"image":"two.png","label":"Two"},{"image":"three.png","label":"Three"}]}},
  {"type":"material3-compose/navigation-bar","values":{"items":[{"label":"Home","icon":"home","selected":"true"},{"label":"Search","icon":"search","selected":"false"},{"label":"Me","icon":"person","selected":"false"}]}}
 ]}}]
JSON
apply "$W146/v24/libraries/material3-compose" $S old "$W146/old-ops.json"
apply "$M3" $S scaf
cat > "$W146/hints-ops.json" <<'JSON'
[{"op":"add_container","as":"$s","name":"Screen","width":360,"height":640,"background":"#FFFFFF"},
 {"op":"create_tree","container":"$s","tree":{"type":"material3-compose/column","values":{"width":"fillMaxWidth","height":"fillMaxHeight"},"children":[
  {"type":"material3-compose/top-app-bar","values":{"composable":"TopAppBar","title":"Title"},"children":[{"type":"material3-compose/icon-button","slot":"actions","values":{"content":"search","contentDescription":"Search"}},{"type":"material3-compose/icon-button","slot":"actions","values":{"content":"more_vert","contentDescription":"More"}}]},
  {"type":"material3-compose/switch","values":{"label":"Wi-Fi","checked":"true","thumbContent":"true","thumbContentContentDescription":"On"}},
  {"type":"material3-compose/button","weight":1,"values":{"contentText":"Save","composable":"Button","width":"fillMaxWidth"}}]}}]
JSON
apply "$M3" $S hints "$W146/hints-ops.json"
cat > "$W146/notices-ops.json" <<'JSON'
[{"op":"add_container","as":"$s","name":"Screen","width":360,"height":640,"background":"#FFFFFF"},
 {"op":"create_tree","container":"$s","tree":{"type":"material3-compose/column","values":{"width":"fillMaxWidth","height":"fillMaxHeight"},"children":[
  {"type":"material3-compose/tabs","values":{"composable":"PrimaryTabRow"},"children":[{"type":"material3-compose/tab","slot":"tabs","values":{"text":"Feed","selected":"true"}}]},
  {"type":"material3-compose/lazy-column","values":{"width":"fillMaxWidth"}},
  {"type":"material3-compose/lazy-column","values":{"width":"fillMaxWidth"}}]}}]
JSON
apply "$M3" $S notices "$W146/notices-ops.json"
mkdir -p "$PRJ/slotlib/components"
cat > "$PRJ/slotlib/slotlib.spec.json" <<'JSON'
{"format":"mapping-spec","formatVersion":48,"id":"slotlib","name":"Slot values","version":1,
 "layers":[{"id":"parts","name":"Parts","color":"#6750A4","annotationTypes":[
  {"id":"box","name":"Box","component":"components/box.json","fields":[{"key":"w","type":"number","default":60}]},
  {"id":"kid","name":"Kid","component":"components/kid.json","fields":[]}]}]}
JSON
cat > "$PRJ/slotlib/components/box.json" <<'JSON'
{"format":"mapping-component","formatVersion":7,"id":"box","name":"Box","size":{"width":300,"height":100},
 "template":{"type":"frame","layout":{"type":"none"},"fill":"#EEEEEE","children":[{"type":"slot","id":"items","anchors":{"left":0,"right":0,"top":0,"bottom":0},"layout":{"type":"row"},"provide":{"width":{"$field":"w","default":60}}}]}}
JSON
cat > "$PRJ/slotlib/components/kid.json" <<'JSON'
{"format":"mapping-component","formatVersion":7,"id":"kid","name":"Kid","size":{"width":40,"height":30},
 "sizing":{"width":{"$field":"$slot.width","default":40},"height":30},
 "template":{"type":"frame","layout":{"type":"none"},"fill":"#6750A4"}}
JSON
apply "$PRJ/slotlib" slotlib.spec.json slots
(cd "$PRJ" && find m3lib fmt6 slotlib old/mapping.json scaf/mapping.json hints notices -type f ! -path '*/proposals/*' | sort | xargs sha256sum) > "$W146/base.txt"
setup_check() {
  node "$REPO/dist-mcp/mapping-mcp.js" --version; mcp list_projects '{}' | jq -c '[.projects[].path]|sort'
  jq -c '[.specializations[]|[.id,.version]]' "$PRJ/old/mapping.json"; jq -c '[(.markings|length),.revision]' "$PRJ/old/mapping.json"
  jq -c '[.version,.formatVersion]' "$PRJ/m3lib/$S"; jq .formatVersion "$PRJ/fmt6/components/top-app-bar.json"; }
a_plan() { mcp plan_library_update '{"project":"old","path":"m3lib"}' > "$W146/plan.json"; }
a_propose() { mcp propose_changes '{"project":"old","title":"R146","operations":[{"op":"update_specialization","file":"m3lib"}]}' > "$W146/prop.json"; }
a_tabs() { for c in PrimaryTabRow SecondaryTabRow; do
  jq -n -c --arg c $c '[{"op":"add_container","as":"$s","name":"Tabs","width":360,"height":200,"background":"#FFFFFF"},{"op":"create_tree","container":"$s","tree":{"as":"$t","type":"material3-compose/tabs","values":{"composable":$c},"children":[{"type":"material3-compose/tab","slot":"tabs","values":{"text":"Feed","selected":"true"}},{"type":"material3-compose/tab","slot":"tabs","values":{"text":"Saved"}}]}}]' > "$W146/ops-tabs.json"
  mcpi render_marking "$(jq -c '{project:"scaf",ref:"$t",zoom:1,padding:0,background:"none",operations:.}' "$W146/ops-tabs.json")" "$c.png" | jq -c '[.format,.width,.height]'
  echo "$c at90 $(for y in 44 45 46 47; do px $c.png 90 $y; done | paste -sd' ') at20 $(px $c.png 20 46) $(px $c.png 20 47) primary-pixels-row46 $(run_of $c.png 46)"; done; }
a_carousel_ops() { local I='{"type":"material3-compose/carousel-item","slot":"content","values":{"image":"a.png","label":"One"}}'
  jq -n -c --argjson i "$I" '[{"op":"add_container","as":"$s","name":"Carousel","width":360,"height":400,"background":"#FFFFFF"},{"op":"create_tree","container":"$s","tree":{"as":"$car","type":"material3-compose/carousel","values":{"composable":"HorizontalMultiBrowseCarousel","width":"fillMaxWidth"},"children":[$i,$i,$i]}}]' > "$W146/ops-car.json"; }
a_carousel_draw() { mcpi render_marking "$(jq -c '{project:"scaf",ref:"$car",zoom:1,padding:0,background:"none",operations:.}' "$W146/ops-car.json")" car.png | jq -c '[.format,.width,.height]'
  for x in 0 100 185 186 193 194 311 312 319 320 359; do echo -n "$x:$(px car.png $x 100) "; done; echo; }
a_menu_ops() { # <y of the anchor button>
  jq -n -c --argjson y "$1" '[{"op":"add_container","as":"$s","name":"Menu","width":360,"height":800,"background":"#FFFFFF"},{"op":"create_marking","as":"$b","container":"$s","rect":{"x":16,"y":$y,"width":82,"height":48},"annotation":{"type":"material3-compose/button","values":{"contentText":"Open","composable":"Button"}}},{"op":"create_tree","container":"$s","tree":{"as":"$m","type":"material3-compose/dropdown-menu","values":{"composable":"DropdownMenu"},"children":[{"type":"material3-compose/dropdown-menu-item","values":{"text":"Edit"}},{"type":"material3-compose/dropdown-menu-item","values":{"text":"Delete"}}]}},{"op":"update_marking","marking":"$m","anchor":{"to":"$b","side":"bottom","align":"start"}},{"op":"snap_to_anchor","marking":"$m"}]' > "$W146/ops-menu.json"; }
a_menu() { a_menu_ops "$1"; mcp plan_changes "$(jq -c '{project:"scaf",operations:.}' "$W146/ops-menu.json")" | jq -r '.summary[-1]|sub("^.*anchor: ";"")'; }
a_menu_draw() { for y in 730 16; do a_menu_ops $y
  mcpi render_marking "$(jq -c '{project:"scaf",ref:"$m",zoom:1,padding:48,operations:.}' "$W146/ops-menu.json")" "menu-$y.png" | jq -c '[.format,.region.y,.width,.height,.drawings]'; echo "$y $(px menu-$y.png 60 100)"; done; }
a_slot() { cat > "$W146/ops-slot.json" <<'JSON'
[{"op":"add_container","as":"$a","name":"Wide","width":400,"height":200,"background":"#FFFFFF"},
 {"op":"create_tree","container":"$a","tree":{"type":"slotlib/box","values":{"w":150},"children":[{"type":"slotlib/kid","slot":"items"}]}},
 {"op":"add_container","as":"$b","name":"Default","width":400,"height":200,"background":"#FFFFFF"},
 {"op":"create_tree","container":"$b","tree":{"type":"slotlib/box","children":[{"type":"slotlib/kid","slot":"items"}]}},
 {"op":"add_container","as":"$c","name":"Alone","width":400,"height":200,"background":"#FFFFFF"},
 {"op":"create_tree","container":"$c","tree":{"type":"slotlib/kid"}}]
JSON
  plan_rects slots "$W146/ops-slot.json"; }
hints() { # <project> [extra arguments, a JSON object]
  local R; R=$(mcp list_markings "{\"project\":\"$1\"}" | jq -r '[.markings[]|select(.component|endswith("column"))][0].ref')
  mcp get_code_hints "$(jq -n -c --arg p "$1" --arg r "$R" --argjson x "${2:-null}" '{project:$p,ref:$r,platform:"compose"} + ($x // {})')"; }
node_of() { jq -c --arg t "$1" '[.tree|..|objects|select(.annotations?)|select(.annotations[0].type==$t)][0]' "$W146/hints.json"; }
notice_counts() { for t in "$@"; do echo -n "$t $(jq -c --arg t $t '[.layers[].annotationTypes[]|select(.id==$t)|((.notices//[])[], (.fields[]|(.notices//[])[]))]|length' "$PRJ/m3lib/$S") "
  mcp get_component "{\"project\":\"scaf\",\"specId\":\"material3-compose\",\"type\":\"$t\"}" | jq -c '[has("notices"),.spec.version]'; done; }
d_ops() { # [navigationIconContentColor]
  jq -n -c --arg c "${1:-}" '[{"op":"add_container","as":"$s","name":"Screen","width":360,"height":300,"background":"#FFFFFF"},{"op":"create_tree","container":"$s","tree":{"as":"$sc","type":"material3-compose/scaffold","values":{"width":"fillMaxWidth","height":"fillMaxHeight","containerColor":"primary"},"children":[{"type":"material3-compose/top-app-bar","slot":"topBar","values":({composable:"TopAppBar",title:"Title"}+(if $c=="" then {} else {navigationIconContentColor:$c} end)),"children":[{"type":"material3-compose/icon-button","slot":"navigationIcon","values":{"content":"menu"}},{"type":"material3-compose/icon-button","slot":"actions","values":{"content":"search"}}]},{"type":"material3-compose/text","slot":"content","values":{"text":"Body"}}]}}]' > "$W146/ops-d.json"; }
d_draw() { d_ops "${1:-}"; plan_rects scaf "$W146/ops-d.json"
  mcpi render_marking "$(jq -c '{project:"scaf",ref:"$sc",zoom:1,padding:0,background:"none",operations:.}' "$W146/ops-d.json")" "d.png" | jq -c '[.format,.width,.height]'; }
unchanged() { (cd "$PRJ" && find m3lib fmt6 slotlib old/mapping.json scaf/mapping.json hints notices -type f ! -path '*/proposals/*' | sort | xargs sha256sum) | diff - "$W146/base.txt" && echo same; }
a_status() { jq -c '[.from,.to,.decision,.refused,.missingMigrationsTotal,.validation.valid,.pendingTotal,.brokenRefs]' "$W146/plan.json"; }
a_losses() { jq -c '[.lossesTotal,[.losses[]|[.typeId,.field,.value]]]' "$W146/plan.json"; }
a_markings() { jq -c '[.steps[]|select(.markings>0)|[.step.type,.step.childType,.markings]]' "$W146/plan.json"; }
a_written() { ls "$PRJ/old/proposals" 2>/dev/null | wc -l; a_propose; jq -c '[.valid,.changes.markings.created,.changes.markings.updated]' "$W146/prop.json"; jq -r '.summary[0]' "$W146/prop.json"; }
a_holds() { local P; P=$(last_proposal old)
  jq -c '[.changes[]|select(.entity=="annotation" and .kind=="create")|.to.type.typeId]|group_by(.)|map([.[0],length])' "$P"
  jq -c '[.changes[]|select(.entity=="annotation" and .kind=="create" and .to.type.typeId=="text-field")|.to.values|[.label,.value]]' "$P"; }
a_anchor() { jq -c '[.changes[]|select(.entity=="marking" and .kind=="update" and .field=="anchor")|.to|[.side,.align]]' "$(last_proposal old)"
  jq -c '[(.markings|length),.revision,(.specializations[0].version)]' "$PRJ/old/mapping.json"; }
a_read() { mcp list_proposals '{"project":"old"}' | jq -c '[.total,(.proposals[0]|[.status,.progress.applied])]'
  mcp get_proposal "$(jq -c '{ref:.proposal.ref}' "$W146/prop.json")" | jq -c '[.proposal.title,.proposal.status,.conflicts]'; }
a_library() { mcp validate_library '{"path":"slotlib","level":3}' | jq -c '[.valid,(.errors|length),(.warnings|length)]'; }
b_node() { [ -s "$W146/hints.json" ] || hints hints > "$W146/hints.json"; node_of "material3-compose/$1"; }
b_notes() { jq -r '.codes["material3-compose/button#Button"].notes' "$W146/hints.json"; }
b_text() { b_node button | jq -c '.annotations[0].values|[.contentText,.label]'; b_notes | grep -o 'content = { Text(<contentText>) }'; }
b_thumb() { b_node switch | jq -c '[.annotations[0].args[]|select(.name=="thumbContent")|.value]'; }
b_fill() { b_node button | jq -c '.annotations[0].values.width'; b_notes | grep -c 'Modifier.fillMaxWidth()'; }
b_weight() { b_node button | jq -c '[.layout.weight,.layout.code,(.annotations[0].values|has("weight"))]'; }
b_actions() { b_node top-app-bar | jq -c '[.annotations[0].args[]|select(.name=="actions")|[.slot,[.children[].annotations[0]|[.type,.values.content]]]]'
  b_node top-app-bar | jq -c '.annotations[0].values|has("actionIcon1")'; }
c_cited() { jq -c '[.layers[].annotationTypes[]|.id as $t|((.notices//[])[], (.fields[]|(.notices//[])[]))|[$t,.kind,.ref]]' "$PRJ/m3lib/$S"; }
c_tree() { hints notices '{"select":{"tree":true}}' | jq -c '[keys,(.treeNotices|to_entries|map([.key,(.value|length),.value[0].ref]))]'; }
c_types() { hints notices '{"select":{"tree":true,"types":true}}' | jq -c '[keys,(.types["material3-compose/lazy-column"].notices|length)]'
  hints notices | jq -c 'has("treeNotices")'; }
d_validate() { mcp validate_library '{"path":"fmt6","level":1}' | jq -c '[.valid,[.errors[]|[.file,.path,.message]]]'
}
d_current() { mcp validate_library '{"path":"m3lib","level":1}' | jq -c '[.valid,.spec.version,.spec.formatVersion,(.errors|length)]'; }
proposals() { for p in old scaf slots hints notices; do echo "$p $(ls "$PRJ/$p/proposals" 2>/dev/null | wc -l)"; done; }
