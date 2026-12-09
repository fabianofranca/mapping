// Plugin of the marking-export fixture (stage #4555, MX1, decision 8): two formats over one `.js`
// file. `generate` only. It writes a JSON tree of `{ type, name, values, children }` built from the
// `parent` of each listed marking.
//
//   scope "marking" (`tree-node`):    the tree rooted at the listed marking whose `ref` is
//                                     `target.marking` (`null` when nothing of the format is listed).
//   scope "container" (`tree-screen`): `{ screen, children }`, one tree per marking with no parent.
function nodeOf(marking, hosted, childrenOf) {
  const annotation = (hosted[marking.ref] || [])[0];
  return {
    type: annotation ? annotation.type : null,
    name: marking.name || (annotation && annotation.name) || null,
    values: annotation ? annotation.values : {},
    children: (childrenOf[marking.ref] || []).map(function (child) {
      return nodeOf(child, hosted, childrenOf);
    }),
  };
}

function generate(input) {
  const hosted = {};
  input.annotations.forEach(function (annotation) {
    (hosted[annotation.host] = hosted[annotation.host] || []).push(annotation);
  });
  const childrenOf = {};
  const roots = [];
  input.markings.forEach(function (marking) {
    if (marking.parent === null) roots.push(marking);
    else (childrenOf[marking.parent] = childrenOf[marking.parent] || []).push(marking);
  });
  let tree;
  if (input.format.scope === 'marking') {
    const target = input.target && input.target.marking;
    const root = input.markings.filter(function (marking) {
      return marking.ref === target;
    })[0];
    tree = root ? nodeOf(root, hosted, childrenOf) : null;
  } else {
    tree = {
      screen: input.containers.length > 0 ? input.containers[0].name : null,
      children: roots.map(function (root) {
        return nodeOf(root, hosted, childrenOf);
      }),
    };
  }
  return JSON.stringify(tree, null, 2) + '\n';
}
