// Generates the icon set of the Material 3 (Compose) package from the npm package
// @material-design-icons/svg 0.14.15 ("filled" folder, Apache License 2.0): every icon of the Filled
// variant, as a `mapping-icons` file (icons/material-icons.json) and the icons/LEIA-ME.txt next to it.
//
//   npm pack @material-design-icons/svg@0.14.15      # into a scratchpad folder, never a dependency
//   tar xzf material-design-icons-svg-0.14.15.tgz
//   node scripts/material3Icons.mjs <folder of the unpacked package> [--out <icons folder>]
//
// `<folder>` holds `filled/<name>.svg` (a folder that is itself the `filled` one also works). The output
// folder is `libraries/material3-compose/icons` by default. The result is deterministic: names in order,
// one `paths` item per drawing element, numbers written the shortest way, the same bytes on every run.
// The test is tests/model/material3IconSet.test.ts.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';

export const ICONS_DIR = 'libraries/material3-compose/icons';
export const PACKAGE_VERSION = '0.14.15';
/** Icons of androidx `Icons.AutoMirrored.Filled` (Compose names); its `_comment` says where it comes from. */
export const AUTO_MIRRORED_FIXTURE = 'tests/fixtures/material3-automirrored-filled.json';

/** The shortest decimal text of a number (at most 4 decimals): `10`, `7.2`, `-3.5`. */
function num(value) {
  const text = String(Math.round(value * 1e4) / 1e4);
  return text === '-0' ? '0' : text;
}

function attributes(source) {
  const found = {};
  for (const match of source.matchAll(/([a-zA-Z:-]+)="([^"]*)"/g))
    found[match[1]] = match[2];
  return found;
}

/** An ellipse as two arcs, in the same compact style as the package's own paths. */
function ellipsePath(cx, cy, rx, ry) {
  const arc = (dx) =>
    `a${num(rx)} ${num(ry)} 0 1 0${dx < 0 ? '-' : ' '}${num(Math.abs(dx))} 0`;
  return `M${num(cx - rx)} ${num(cy)}${arc(2 * rx)}${arc(-2 * rx)}z`;
}

/** The `paths` items of one SVG: one per `<path>`, `<circle>` and `<ellipse>`, in document order. */
export function pathsOf(svg) {
  const paths = [];
  for (const match of svg.matchAll(/<(path|circle|ellipse)\b([^>]*?)\/?>/g)) {
    const attr = attributes(match[2]);
    if (match[1] === 'path') {
      const item = { d: attr.d };
      if (attr['fill-rule'] === 'evenodd') item.fillRule = 'evenodd';
      paths.push(item);
    } else {
      const rx = Number(match[1] === 'circle' ? attr.r : attr.rx);
      const ry = Number(match[1] === 'circle' ? attr.r : attr.ry);
      paths.push({ d: ellipsePath(Number(attr.cx), Number(attr.cy), rx, ry) });
    }
  }
  if (paths.length === 0 || paths.some((item) => item.d === undefined))
    throw new Error('an SVG with no drawable element');
  return paths;
}

const pascal = (name) =>
  name
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');

/** The icon set (an object) of a folder with the `.svg` files, in name order. */
export function buildIconSet(svgFolder, autoMirrored) {
  const names = readdirSync(svgFolder)
    .filter((file) => file.endsWith('.svg'))
    .map((file) => file.slice(0, -4))
    .sort();
  const icons = {};
  let mirrored = false;
  let fillRule = false;
  for (const name of names) {
    const paths = pathsOf(readFileSync(join(svgFolder, `${name}.svg`), 'utf8'));
    const mirror = autoMirrored.has(pascal(name));
    mirrored ||= mirror;
    fillRule ||= paths.some((item) => item.fillRule !== undefined);
    icons[name] = mirror ? { mirror: true, paths } : { paths };
  }
  // The lowest version the content needs: 2 adds `mirror`, 3 adds the per-path `fillRule`.
  const formatVersion = fillRule ? 3 : mirrored ? 2 : 1;
  return { format: 'mapping-icons', formatVersion, viewBox: [24, 24], icons };
}

/** The text of icons/LEIA-ME.txt for a set (the count and the version come from it). */
export function readmeOf(set) {
  const count = Object.keys(set.icons).length;
  const mirrored = Object.values(set.icons).filter((icon) => icon.mirror === true).length;
  return `Icons of the Material 3 (Compose) package
=========================================

The specialization (material3-compose.spec.json) declares the set in "icons":

  - icons/material-icons.json (mapping-icons, formatVersion ${set.formatVersion}, viewBox 24 x 24)

The set is the whole Material Icons Filled variant (Compose's Icons.Default): ${count} icons, with
the drawing taken from the npm package @material-design-icons/svg ${PACKAGE_VERSION} ("filled"
folder), licensed under the Apache License 2.0. The license text is in LICENSE-material-icons.txt,
next to it.

The name of each icon is the package's, in snake_case (home, keyboard_arrow_right), in order. The icon
fields of the types are icon fields and store that same name: one spelling, no translation in the
components. The Compose name (Home, KeyboardArrowRight) only appears in the code of the icon type
(values.imageVector: Icons.Filled.Home). An icon that is a circle or an ellipse in the package becomes
a path of two arcs, and an icon with several elements takes one "paths" item per element ("fillRule":
"evenodd" where the package says so).

"mirror": true marks the ${mirrored} icons that androidx puts in Icons.AutoMirrored.Filled (arrow_back,
arrow_forward, keyboard_arrow_left, keyboard_arrow_right, list, send, help...): in the rtl reading
direction the drawing flips them horizontally. The list comes from the androidx.compose.material
material-icons-core and -extended 1.7.8 artifacts (tests/fixtures/material3-automirrored-filled.json).
The formatVersion is the lowest the content needs (2 for "mirror", 3 for "fillRule").

To generate the set again (the file and this text are overwritten, byte for byte the same):

  npm pack @material-design-icons/svg@${PACKAGE_VERSION}      (in a scratch folder: never a dependency)
  tar xzf material-design-icons-svg-${PACKAGE_VERSION}.tgz
  node scripts/material3Icons.mjs <folder>/package

then \`npm run build:material3-zip\` for examples/material3-compose.zip. The generator is
scripts/material3Icons.mjs; its test is tests/model/material3IconSet.test.ts.
`;
}

async function main(argv) {
  const out = argv.indexOf('--out');
  const outDir = out >= 0 ? argv[out + 1] : ICONS_DIR;
  const folder = argv.find(
    (arg, i) => !arg.startsWith('--') && (out < 0 || i !== out + 1),
  );
  if (!folder || !outDir)
    throw new Error(
      'usage: node scripts/material3Icons.mjs <package folder> [--out <folder>]',
    );
  const svgFolder = existsSync(join(folder, 'filled')) ? join(folder, 'filled') : folder;
  const fixture = JSON.parse(readFileSync(AUTO_MIRRORED_FIXTURE, 'utf8'));
  const set = buildIconSet(svgFolder, new Set(fixture.names));
  const file = join(outDir, 'material-icons.json');
  const config = (await resolveConfig(join(ICONS_DIR, 'material-icons.json'))) ?? {};
  const json = await format(JSON.stringify(set), { ...config, parser: 'json' });
  await mkdir(outDir, { recursive: true });
  await writeFile(file, json);
  await writeFile(join(outDir, 'LEIA-ME.txt'), readmeOf(set));
  process.stdout.write(
    `wrote ${file} (${Object.keys(set.icons).length} icons, formatVersion ${set.formatVersion})\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
