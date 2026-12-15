import JSZip from 'jszip';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  addContainer,
  buildProposal,
  createMarking,
  proposalFilePath,
  removeMarking,
  renameContainer,
  serialize,
  serializeProposal,
  type Project,
} from '../../src/model';
import { FIXTURE_IMAGES } from './proposalFixture';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #3206, RV4 (item 1 and decision 7): in the review, a marking the proposal removes is selected
// where it is drawn. The steps to reproduce: a screen (390 × 844) with "Hero card" at (16, 88, 358, 300);
// the proposal removes it and creates "Promo banner" at (16, 120, 358, 80). A click on the faded area of
// "Hero card" outside "Promo banner" selects it (it used to select the container "Home"); a click inside
// "Promo banner" selects the banner, and a second click on the same point reaches "Hero card".

const NOW = '2026-11-28T12:00:00.000Z';
const WIDTH = 390;

/** R63's own container: no image file, a white background and a 1.25 placement (`proposal-components.zip`). */
let bare = false;

function bareContainer(p: Project): Project {
  return {
    ...p,
    containers: p.containers.map((c) => ({
      ...c,
      file: null,
      background: '#FFFFFF',
      placement: { x: -45, y: -100, scale: 1.25 },
    })),
  };
}

function baseProject(): Project {
  let p = projectWithLayer({
    id: '00000000-0000-4000-8000-0000000e2e32',
    name: 'Store',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Components', color: '#1e88e5' },
  });
  p = addContainer(p, {
    id: 'I1',
    file: 'images/checkout.png',
    width: WIDTH,
    height: 844,
  });
  p = renameContainer(p, 'I1', 'Home');
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    name: 'Hero card',
    rect: { x: 16, y: 88, width: 358, height: 300 },
  });
  if (bare) {
    p = createMarking(p, {
      id: 'N0',
      containerId: 'I1',
      name: 'Existing',
      rect: { x: 144, y: 40, width: 72, height: 40 },
    });
  }
  return bare ? bareContainer(p) : p;
}

async function proposalZip(): Promise<Buffer> {
  const base = baseProject();
  let after = removeMarking(base, 'M1');
  after = createMarking(after, {
    id: 'M2',
    containerId: 'I1',
    name: 'Promo banner',
    rect: { x: 16, y: 120, width: 358, height: 80 },
  });
  if (bare) {
    after = removeMarking(after, 'N0');
    after = createMarking(after, {
      id: 'N1',
      containerId: 'I1',
      name: 'Swap chip',
      rect: { x: 150, y: 44, width: 60, height: 32 },
    });
  }
  const proposal = buildProposal(base, after, {
    id: 'swap-hero',
    title: 'Swap the hero',
    createdAt: NOW,
  });
  const zip = new JSZip();
  const add = (path: string, content: string | Buffer) =>
    zip.file(path, content, { date: new Date(NOW), compression: 'DEFLATE' });
  add('mapping.json', serialize(base));
  if (!bare) add('images/checkout.png', FIXTURE_IMAGES['images/checkout.png']);
  add(proposalFilePath(proposal.id), serializeProposal(proposal));
  return zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}

async function openReview(page: Page): Promise<Locator> {
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'store.zip',
      mimeType: 'application/zip',
      buffer: await proposalZip(),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  for (const key of ['Digit1', 'Digit3', 'Digit7']) {
    await page.keyboard.press(`Control+Shift+${key}`);
  }
  await page
    .getByRole('button', { name: /^(Review|Continue)/ })
    .first()
    .click();
  const host = page.locator('.canvas-host');
  // Both is the first view; the removed marking is drawn faded.
  await expect(host).toHaveAttribute('data-review-removed', bare ? '2' : '1');
  return host;
}

/** The screen point of a pixel of the container "Home" (placement scale 1 on the canvas). */
async function screenPoint(host: Locator, px: number, py: number) {
  const origin = await host.boundingBox();
  const boxes = ((await host.getAttribute('data-container-boxes')) ?? '').split(';');
  const view = ((await host.getAttribute('data-viewport')) ?? '').split(' ').map(Number);
  const [, bx, by, bw] = (boxes[0] ?? '').split(' ');
  if (!origin || view.length !== 3 || bw === undefined) throw new Error('no view');
  const [vx = 0, vy = 0, scale = 1] = view;
  const k = Number(bw) / WIDTH;
  return {
    x: origin.x + (Number(bx) + px * k) * scale + vx,
    y: origin.y + (Number(by) + py * k) * scale + vy,
  };
}

const crumb = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('button', { name: `Marking ${name}` });

test('a click on the faded removed marking selects it, and a second click inside the banner reaches it', async ({
  page,
}) => {
  const host = await openReview(page);

  // Step 3: the hatched area of "Hero card" outside "Promo banner" (near its bottom).
  const hero = await screenPoint(host, 200, 360);
  await page.mouse.click(hero.x, hero.y);
  await expect(crumb(page, 'Hero card')).toBeVisible();
  // "Hero card" and "Promo banner" overlap, so they are one replacement (RV7): Details shows its card.
  await expect(page.getByRole('region', { name: 'Replacement' })).toBeVisible();
  // It is not the container "Home" (in a mid-width bar the middle crumb folds into the "…" path menu,
  // so it is attached but not always visible).
  await expect(
    page
      .getByRole('navigation')
      .getByRole('button', { name: 'Image Home', includeHidden: true }),
  ).toBeAttached();

  // Step 4: inside "Promo banner" the created marking is the topmost hit; clicking again on the same
  // point goes down to the removed "Hero card".
  const banner = await screenPoint(host, 200, 150);
  await page.mouse.click(banner.x, banner.y);
  await expect(crumb(page, 'Promo banner')).toBeVisible();
  await page.mouse.click(banner.x, banner.y);
  await expect(crumb(page, 'Hero card')).toBeVisible();
});

test('the Tree in Both lists "Hero card" struck and selecting its row selects it; After does not list it', async ({
  page,
}) => {
  const host = await openReview(page);
  const row = page.getByRole('button', { name: 'Hero card, removed by the proposal' });
  await expect(row).toBeVisible();
  await expect(row.locator('.tree-label')).toHaveCSS(
    'text-decoration-line',
    'line-through',
  );
  await row.click();
  await expect(crumb(page, 'Hero card')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Replacement' })).toBeVisible();

  // After: what leaves is neither drawn nor listed.
  await page
    .getByRole('group', { name: 'Canvas view' })
    .getByRole('button', { name: 'After', exact: true })
    .click();
  await expect(host).toHaveAttribute('data-review-removed', '0');
  await expect(
    page.getByRole('button', { name: 'Hero card, removed by the proposal' }),
  ).toHaveCount(0);
});

test('R63.5 (stage #5229, CL1: 4.1): the same click selects the removed marking in an image-less container placed at 1.25', async ({
  page,
}) => {
  bare = true;
  try {
    const host = await openReview(page);
    const hero = await screenPoint(host, 200, 240);
    await page.mouse.click(hero.x, hero.y);
    await expect(crumb(page, 'Hero card')).toBeVisible();
  } finally {
    bare = false;
  }
});

test('R63.5 (stage #5229, CL2: 1.1): the click selects the removed marking at every zoom; data-selection stays null and a second click goes up to the screen', async ({
  page,
}) => {
  bare = true;
  try {
    const host = await openReview(page);
    const zoom = async (steps: number) => {
      const box = await host.boundingBox();
      if (!box) throw new Error('no host');
      await page.keyboard.down('Control');
      await page.mouse.move(box.x + 300, box.y + 300);
      for (let i = 0; i < Math.abs(steps); i++) {
        await page.mouse.wheel(0, steps > 0 ? 100 : -100);
      }
      await page.keyboard.up('Control');
      await page.waitForTimeout(300);
    };
    const replacement = page.getByRole('region', { name: 'Replacement' });
    // Fit-ish (about 68%), then about 18% and then about 130%, as in the tester's report (21%, 128%).
    for (const steps of [0, 6, -9]) {
      if (steps !== 0) await zoom(steps);
      await page.keyboard.press('Escape');
      await expect(replacement).toHaveCount(0);
      const hero = await screenPoint(host, 180, 240);
      await page.mouse.click(hero.x, hero.y);
      // Selected where it is drawn: the breadcrumb and the Replacement card name it.
      await expect(crumb(page, 'Hero card')).toBeVisible();
      await expect(replacement).toBeVisible();
      // A removed marking is not in the drawn project: the host's `data-selection` is `null` for it.
      await expect(host).not.toHaveAttribute('data-selection', /./);
      // The same point again goes up the chain (the click-again rule), to the screen "Home".
      await page.mouse.click(hero.x, hero.y);
      await expect(host).toHaveAttribute('data-selection', 'image I1');
    }
  } finally {
    bare = false;
  }
});
