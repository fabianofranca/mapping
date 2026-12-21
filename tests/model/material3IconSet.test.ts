// A2 of the Material 3 delivery (#5319, decision 13): the library carries the full Material Icons Filled set
// (2,122 icons of @material-design-icons/svg 0.14.15), written by scripts/material3Icons.mjs. The package is
// not in the repository (it is packed into a scratchpad), so the generator is proven on a small synthetic copy
// of its "filled" folder, and the committed set is checked against what the generator promises.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import autoMirroredFixture from '../fixtures/material3-automirrored-filled.json';
import { validateLibrary } from '../../src/model/library';
import { SPEC_FILE, files } from '../support/material3Library';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

interface IconSet {
  format: string;
  formatVersion: number;
  viewBox: [number, number];
  icons: Record<string, { mirror?: boolean; paths: { d: string; fillRule?: string }[] }>;
}

const SET_FILE = 'libraries/material3-compose/icons/material-icons.json';
const set = JSON.parse(readFileSync(SET_FILE, 'utf8')) as IconSet;
const pascal = (name: string): string =>
  name
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
const autoMirrored = new Set<string>((autoMirroredFixture as { names: string[] }).names);

/** The 164 names of the set before A2 (the subset the library had). */
const TODAY: string[] = `
access_time
account_box
account_circle
add
add_circle
alarm
apps
archive
arrow_back
arrow_downward
arrow_drop_down
arrow_drop_up
arrow_forward
arrow_upward
attach_money
attachment
block
bluetooth
bolt
bookmark
bookmark_border
build
calendar_today
call
cancel
chat
check
check_box
check_box_outline_blank
check_circle
chevron_left
chevron_right
clear
close
cloud
cloud_download
cloud_upload
code
comment
content_copy
content_cut
content_paste
create
credit_card
dark_mode
dashboard
date_range
delete
description
directions_car
done
download
edit
edit_calendar
email
error
error_outline
event
exit_to_app
expand_less
expand_more
face
favorite
favorite_border
filter_list
first_page
flag
flight
folder
folder_open
forum
fullscreen
group
help
help_outline
history
home
image
inbox
info
insert_drive_file
key
keyboard
keyboard_arrow_down
keyboard_arrow_left
keyboard_arrow_right
keyboard_arrow_up
label
language
last_page
light_mode
lightbulb
link
list
location_on
lock
lock_open
login
logout
mail_outline
map
menu
menu_open
mic
more_horiz
more_vert
navigation
notifications
notifications_none
palette
pause
payment
people
person
person_add
phone
place
play_arrow
public
radio_button_checked
radio_button_unchecked
receipt
redo
refresh
reply
report
save
schedule
search
security
send
settings
share
shopping_bag
shopping_cart
skip_next
skip_previous
sort
star
star_border
star_half
stop
store
sync
terminal
thumb_down
thumb_up
timer
today
toggle_off
toggle_on
tune
undo
upload
verified_user
videocam
visibility
visibility_off
volume_off
volume_up
warning
wifi
zoom_in
zoom_out
`
  .trim()
  .split('\n');

const here = (path: string): string => join(process.cwd(), path);
const tmp = mkdtempSync(join(tmpdir(), 'm3icons-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** A synthetic package folder: a path, several paths, a circle, an ellipse, an evenodd path and a mirrored one. */
function syntheticPackage(): string {
  const root = join(tmp, 'package');
  mkdirSync(join(root, 'filled'), { recursive: true });
  const svg = (inner: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${inner}</svg>`;
  const put = (name: string, inner: string): void =>
    writeFileSync(join(root, 'filled', `${name}.svg`), svg(inner));
  put('home', '<path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/>');
  put('access_time', '<path d="M1 1h2v2z"/><path d="M5 5h2v2z"/>');
  put('brightness_1', '<circle cx="12" cy="12" r="10"/>');
  put('oval', '<ellipse cx="12" cy="12" rx="10" ry="6"/>');
  put('ring', '<path fill-rule="evenodd" d="M2 2h20v20H2zM6 6v12h12V6z"/>');
  put('arrow_back', '<path d="M20 11H7.83l5.59-5.59z"/>');
  return root;
}

function generate(
  pkg: string,
  out: string,
): { set: IconSet; bytes: string; readme: string } {
  execFileSync('node', [here('scripts/material3Icons.mjs'), pkg, '--out', out], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });
  return {
    set: JSON.parse(readFileSync(join(out, 'material-icons.json'), 'utf8')) as IconSet,
    bytes: readFileSync(join(out, 'material-icons.json'), 'utf8'),
    readme: readFileSync(join(out, 'LEIA-ME.txt'), 'utf8'),
  };
}

describe('the generator scripts/material3Icons.mjs', () => {
  it('writes the same bytes when it runs twice', () => {
    const pkg = syntheticPackage();
    const first = generate(pkg, join(tmp, 'out1'));
    const second = generate(pkg, join(tmp, 'out2'));
    const again = generate(pkg, join(tmp, 'out1'));
    expect(second.bytes).toBe(first.bytes);
    expect(again.bytes).toBe(first.bytes);
    expect(second.readme).toBe(first.readme);
  });

  it('turns the shapes into paths, keeps one path per element, marks mirror and raises the version only as needed', () => {
    const { set: out, readme } = generate(syntheticPackage(), join(tmp, 'out3'));
    expect(out.format).toBe('mapping-icons');
    expect(out.viewBox).toEqual([24, 24]);
    expect(Object.keys(out.icons)).toEqual([
      'access_time',
      'arrow_back',
      'brightness_1',
      'home',
      'oval',
      'ring',
    ]);
    expect(out.icons.access_time!.paths).toHaveLength(2);
    expect(out.icons.brightness_1!.paths).toEqual([
      { d: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0z' },
    ]);
    expect(out.icons.oval!.paths).toEqual([
      { d: 'M2 12a10 6 0 1 0 20 0a10 6 0 1 0-20 0z' },
    ]);
    expect(out.icons.ring!.paths[0]!.fillRule).toBe('evenodd');
    expect(out.icons.arrow_back!.mirror).toBe(true);
    expect(out.icons.home!.mirror).toBeUndefined();
    expect(out.formatVersion).toBe(3);
    expect(readme).toContain('6 icons');
    expect(readme).toContain('scripts/material3Icons.mjs');
  });

  it('writes formatVersion 2 when no icon needs fillRule, and 1 when none is mirrored either', () => {
    const pkg = syntheticPackage();
    rmSync(join(pkg, 'filled', 'ring.svg'));
    expect(generate(pkg, join(tmp, 'out4')).set.formatVersion).toBe(2);
    rmSync(join(pkg, 'filled', 'arrow_back.svg'));
    expect(generate(pkg, join(tmp, 'out5')).set.formatVersion).toBe(1);
  });
});

describe('the committed Material Icons Filled set', () => {
  it('has the 2,122 icons of the package, in name order, and validates with no warning', () => {
    expect(set.format).toBe('mapping-icons');
    expect(set.viewBox).toEqual([24, 24]);
    const names = Object.keys(set.icons);
    expect(names).toHaveLength(2122);
    // In name order in the file: JS lists the integer-like names ("123", "360") first, then the rest sorted.
    const written = [...readFileSync(SET_FILE, 'utf8').matchAll(/^ {4}"([^"]+)":/gm)].map(
      (match) => match[1],
    );
    expect(written).toEqual(names);
    const rest = names.filter((name) => !/^\d+$/.test(name));
    expect(rest).toEqual([...rest].sort());
    for (const icon of Object.values(set.icons))
      expect(icon.paths.length).toBeGreaterThan(0);
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(withoutFieldOnlyInCode(report.warnings)).toEqual([]);
  }, 30_000);

  it('has every one of the 164 names of before, and the four the delivery adds', () => {
    expect(TODAY).toHaveLength(164);
    for (const name of [
      ...TODAY,
      'mail',
      'music_note',
      'local_grocery_store',
      'phone_android',
    ])
      expect(set.icons[name], name).toBeDefined();
  });

  it('marks mirror on exactly the names of the AutoMirrored fixture that the set has', () => {
    const expected = Object.keys(set.icons).filter((name) =>
      autoMirrored.has(pascal(name)),
    );
    const marked = Object.entries(set.icons)
      .filter(([, icon]) => icon.mirror === true)
      .map(([name]) => name);
    expect(marked).toEqual(expected);
    expect(marked.length).toBeGreaterThanOrEqual(24);
    for (const [name, icon] of Object.entries(set.icons))
      if (!expected.includes(name)) expect(icon.mirror, name).toBeUndefined();
  });

  it('uses the lowest formatVersion the content needs (3 for the evenodd icons, with mirror)', () => {
    const needsFillRule = Object.values(set.icons).some((icon) =>
      icon.paths.some((path) => path.fillRule !== undefined),
    );
    expect(needsFillRule).toBe(true);
    expect(set.formatVersion).toBe(3);
  });
});
