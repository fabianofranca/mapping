// Plugin of the marking-import fixture (stage #3609, B1, decision 26): a `marking` format over a card
// and its rows, `{ title, rows: [{ label, value }] }`.
//
//   generate: writes the target card and its row children.
//   parse, no target:   creates a container `$c` (background only) and the card with its rows.
//   parse, with target: matches the target's `row` children by `label`; updates the changed `value`
//                       and the card's `title`, creates a row for a new label and warns once for each
//                       stored label that is not in the file (nothing is deleted).
function hostedBy(input) {
  const hosted = {};
  input.annotations.forEach(function (annotation) {
    (hosted[annotation.host] = hosted[annotation.host] || []).push(annotation);
  });
  return hosted;
}

function generate(input) {
  const hosted = hostedBy(input);
  const target = input.target && input.target.marking;
  const card = input.markings.filter(function (m) {
    return m.ref === target;
  })[0];
  if (!card) return JSON.stringify({ title: '', rows: [] }, null, 2) + '\n';
  const own = (hosted[card.ref] || [])[0];
  const rows = input.markings
    .filter(function (m) {
      return m.parent === card.ref;
    })
    .map(function (m) {
      const a = (hosted[m.ref] || [])[0];
      return { label: a.values.label, value: a.values.value };
    });
  return JSON.stringify({ title: own.values.title, rows: rows }, null, 2) + '\n';
}

function parse(text, input) {
  const data = JSON.parse(text);
  const target = input.target && input.target.marking;
  const operations = [];
  const warnings = [];
  if (!target) {
    operations.push({
      op: 'add_container',
      as: '$c',
      name: data.title,
      width: 600,
      height: 600,
      background: '#FFFFFF',
    });
    operations.push({
      op: 'create_marking',
      as: '$card',
      container: '$c',
      rect: { x: 40, y: 40, width: 300, height: 200 },
      name: data.title,
      annotation: { type: 'marking-import/card', values: { title: data.title } },
    });
    data.rows.forEach(function (row) {
      operations.push({
        op: 'create_marking',
        container: '$c',
        inside: '$card',
        slot: 'rows',
        annotation: { type: 'marking-import/row', values: row },
      });
    });
    return { operations: operations, warnings: warnings };
  }
  const hosted = hostedBy(input);
  const card = (hosted[target] || [])[0];
  if (card && card.values.title !== data.title) {
    operations.push({
      op: 'update_annotation',
      annotation: card.ref,
      values: { title: data.title },
    });
  }
  const stored = {};
  input.markings.forEach(function (m) {
    const a = (hosted[m.ref] || [])[0];
    if (m.parent === target && a && a.type === 'row') {
      stored[a.values.label] = a;
    }
  });
  data.rows.forEach(function (row) {
    const found = stored[row.label];
    if (!found) {
      operations.push({
        op: 'create_marking',
        container: input.target.container,
        inside: target,
        slot: 'rows',
        annotation: { type: 'marking-import/row', values: row },
      });
    } else if (found.values.value !== row.value) {
      operations.push({
        op: 'update_annotation',
        annotation: found.ref,
        values: { value: row.value },
      });
    }
  });
  Object.keys(stored).forEach(function (label) {
    const present = data.rows.some(function (row) {
      return row.label === label;
    });
    if (!present) warnings.push('row ' + label + ' is not in the file: kept');
  });
  return { operations: operations, warnings: warnings };
}
