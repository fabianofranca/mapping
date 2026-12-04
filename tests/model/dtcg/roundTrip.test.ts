// FD3 (#3819, decision 23 of #3088): the round trip. A library whose tokens use only literals, whole-token
// aliases, per-axis values on one axis, `$description` and `$group` is exported along that axis and the files
// are imported again (same axis, `names: "leaf"`) into a library with no `tokens`: the result has the same
// `values` and `axes`. A color comes back as lower-case hex, so the comparison lowercases the colors.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SpecTokens } from '../../../src/model/components/tokens';
import { exportTokens, type ExportedFile } from '../../../src/model/dtcg/exportTokens';
import { importTokens, type ImportDocument } from '../../../src/model/dtcg/importTokens';

type Json = Record<string, unknown>;

/** The colors of a value as lower-case hex (the one spelling the importer writes). */
function lowerColors(node: unknown): unknown {
  if (typeof node === 'string')
    return /^#[0-9a-f]+$/i.test(node) ? node.toLowerCase() : node;
  if (Array.isArray(node)) return node.map(lowerColors);
  if (typeof node === 'object' && node !== null) {
    return Object.fromEntries(
      Object.entries(node).map(([key, value]) => [key, lowerColors(value)]),
    );
  }
  return node;
}

function exported(tokens: SpecTokens, axis: string | undefined): ExportedFile[] {
  const result = exportTokens('lib', tokens, axis === undefined ? {} : { axis });
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return [...result.files];
}

/** Imports the files the way `plan_tokens_import` would: each file with its axis and entry. */
function back(files: readonly ExportedFile[]): Json {
  const documents: ImportDocument[] = files.map((file) => ({
    label: file.name,
    content: file.document,
    ...(file.axis === undefined ? {} : { axis: file.axis }),
    ...(file.entry === undefined ? {} : { entry: file.entry }),
  }));
  const result = importTokens(undefined, documents, { names: 'leaf' });
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  expect(result.report.dropped).toEqual([]);
  return result.tokens as unknown as Json;
}

describe('round trip: export_tokens then plan_tokens_import (decision 23)', () => {
  it('the shared ui library, along the axis theme', () => {
    const spec = JSON.parse(
      readFileSync('tests/fixtures/screen-libraries/ui/ui.spec.json', 'utf8'),
    ) as { tokens: SpecTokens };
    const files = exported(spec.tokens, 'theme');
    expect(files.map((file) => file.name)).toEqual([
      'lib.light.tokens.json',
      'lib.dark.tokens.json',
    ]);
    const tokens = back(files);
    expect(tokens.axes).toEqual(spec.tokens.axes);
    expect(lowerColors(tokens.values)).toEqual(lowerColors(spec.tokens.values));
  });

  it('an inline library: literals, an alias, a per-axis alias, a root token, a description and a group', () => {
    const inline: SpecTokens = {
      axes: { density: ['regular', 'compact'] },
      values: {
        brand: { $value: '#336699', $description: 'The brand color.', $group: 'color' },
        'brand-soft': { $value: { $token: 'brand' }, $group: 'color' },
        gap: { $value: { $axis: 'density', regular: 16, compact: 8 }, $group: 'space' },
        tint: {
          $value: {
            $axis: 'density',
            regular: { $token: 'brand' },
            compact: '#00000080',
          },
          $group: 'color',
        },
        'font-body': '"Mapping Sans", Inter, sans-serif',
        'radius-md': 12,
      },
    };
    const files = exported(inline, 'density');
    const tokens = back(files);
    expect(tokens.axes).toEqual(inline.axes);
    expect(lowerColors(tokens.values)).toEqual(lowerColors(inline.values));
  });

  it('a library with the legacy modes comes back on the axis mode', () => {
    const legacy: SpecTokens = {
      modes: ['light', 'dark'],
      values: { surface: { light: '#ffffff', dark: '#101010' }, gap: 8 },
    };
    const files = exported(legacy, 'mode');
    const tokens = back(files);
    expect(tokens.axes).toEqual({ mode: ['light', 'dark'] });
    expect(tokens.values).toEqual({
      surface: { $axis: 'mode', light: '#ffffff', dark: '#101010' },
      gap: 8,
    });
  });

  it('without an axis the one file is the base and comes back as plain values', () => {
    const inline: SpecTokens = {
      values: {
        brand: { $value: '#336699', $group: 'color' },
        'brand-soft': { $value: { $token: 'brand' }, $group: 'color' },
        gap: 8,
      },
    };
    const files = exported(inline, undefined);
    expect(files.map((file) => file.name)).toEqual(['lib.tokens.json']);
    expect(lowerColors(back(files).values)).toEqual(inline.values);
  });
});
