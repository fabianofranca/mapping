// dropSlots.mjs: the swapped minimal components of the test scripts have no slot node, so the type's named
// slots (and their `code.compose.slots`) would have no component to hold them: the validator errors.
import fs from 'node:fs';

/** Removes `slots` and `code.compose.slots` from the types `ids` of the spec `dir`/material3-compose.spec.json. */
export function dropSlots(dir, ids) {
  const specFile = dir + '/material3-compose.spec.json';
  if (!fs.existsSync(specFile)) return;
  const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
  for (const layer of spec.layers)
    for (const type of layer.annotationTypes)
      if (ids.includes(type.id)) {
        delete type.slots;
        if (type.code?.compose) delete type.code.compose.slots;
      }
  fs.writeFileSync(specFile, JSON.stringify(spec, null, 2));
}
