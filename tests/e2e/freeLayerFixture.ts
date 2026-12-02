import JSZip from 'jszip';
import { serialize } from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';
import { expect, type Locator, type Page } from '@playwright/test';
import { enterEdit } from './helpers';

// Stage #3180: a project created in the UI has no free layer (only the Notes one) and the app
// cannot create one from scratch yet. Flows that need a free layer open this prepared project
// (one free "Layer 1", no images) from a zip.
// The Playwright runner cannot import the bundled libraries (`?raw`), so Notes is not applied.

const NOW = '2026-11-05T12:00:00.000Z';

/** Zip of a project with a single free layer "Layer 1" and one empty page. */
export async function freeLayerZip(name: string): Promise<Buffer> {
  const p = projectWithLayer({
    id: '00000000-0000-4000-8000-0000000003180',
    name,
    now: NOW,
    firstLayer: { id: 'L1', name: 'Layer 1', color: '#1e88e5' },
    firstPage: { id: 'PG1', name: 'Page 1' },
  });
  const zip = new JSZip();
  const opts = { date: new Date(NOW), compression: 'DEFLATE' as const };
  zip.file('mapping.json', serialize(p), opts);
  return zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}

/** Opens the prepared free-layer project (instead of "New project") and enters Edit. */
export async function openFreeLayerProject(
  page: Page,
  name: string,
  url = '/',
): Promise<void> {
  await page.goto(url);
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'free-layer.zip',
      mimeType: 'application/zip',
      buffer: await freeLayerZip(name),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);
}

/**
 * Adds an annotation through the Annotations "+" menu (stage #3180, L4): `layer` picks the entry by name,
 * and without it the first one (a free layer, the "Free" group comes first).
 */
export async function addAnnotationIn(
  scope: Page | Locator,
  layer?: string,
): Promise<void> {
  await scope
    .getByRole('button', { name: 'Add annotation', exact: true })
    .first()
    .click();
  const items = scope.getByRole('menuitem');
  await (
    layer === undefined
      ? items.first()
      : items.filter({ hasText: new RegExp(`^${layer}`) }).first()
  ).click();
}
