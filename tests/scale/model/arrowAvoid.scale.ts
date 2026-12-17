import { describe, it } from 'vitest';
import { arrowRoute, type Project } from '../../../src/model';
import { crossingGrid } from '../../model/arrowAvoidFixture';
import { GROWTH_OPTIONS, expectLinearGrowth } from '../../support/growth';

// Growth of the route around the screens (stage #5409, A1; decision 15, budget d): n and 4n screens with 1.25 n arrows
// that each cross at least one screen, all routed cold; the search reads only the obstacles of each arrow's window, so
// the cost is linear in the arrows (ratio < 6×).
const build = (screens: number): Project =>
  crossingGrid(Math.round(screens / 4), Math.round(screens * 1.25));

describe('arrows around screens growth (n = 120, 4n = 480 screens)', () => {
  it('routes every arrow around the screens it crosses', GROWTH_OPTIONS, () => {
    expectLinearGrowth('arrowRoute around screens', {
      build,
      n: 120,
      run: (p) => {
        const routes = p.arrows.map((a) => arrowRoute(p, a));
        if (!routes.every((r) => r?.detour))
          throw new Error('every arrow should go around a screen');
        return routes;
      },
      runs: 21,
    });
  });
});
