import type { ReadonlySignal } from '@preact/signals';
import {
  PLAN_DESIGN_CHECKS,
  auditContainer,
  changedContainers,
  changedMarkings,
  containerNews,
  type ComponentCatalog,
  type ComponentDrawings,
  type ContainerNews,
  type DesignAudit,
  type PatchResult,
  type Project,
} from '../model';

// On-demand design audits for the app (stage #3637, phase A3, decisions 7, 8 and 10). Two reads: the review's new
// findings per changed container (`proposalDesign`) and a container's full audit (`containerDesign`). Nothing here is
// a `computed` or an effect: an audit runs only when a component asks, and its result is memoized by the project
// objects it read (and the drawings and catalog they were drawn with), so reopening, panning and zooming never run
// it again, and an edit while nothing asks runs nothing.

/** One container the proposal changes that has a new finding (decision 7). */
export interface ProposalDesignEntry extends ContainerNews {
  readonly containerId: string;
}

/** What the review's Design group shows: the containers with a new finding, in the project's order. */
export interface ProposalDesign {
  readonly entries: readonly ProposalDesignEntry[];
}

const NO_DESIGN: ProposalDesign = { entries: [] };

export interface DesignAuditSources {
  /** The current project (the "before" side of the review). */
  readonly committed: ReadonlySignal<Project | null>;
  /** The proposal open in the review; `null` outside it. */
  readonly proposalId: ReadonlySignal<string | null>;
  /** The "as it would be" project (`review.derived.preview`). */
  readonly preview: ReadonlySignal<PatchResult | null>;
  /** The project in view (`review.derived.shownProject`): what a container's own section audits. */
  readonly shown: ReadonlySignal<Project | null>;
  /** The component catalog the drawings come from (`review.components.catalog`). */
  readonly catalog: ReadonlySignal<ComponentCatalog>;
  /** Drawings of a project (`derived.drawingsOf`). */
  drawingsOf(p: Project | null): ComponentDrawings;
  /** Drawings of the stock project the audit separates the library's own findings with (`derived.stockDrawingsOf`). */
  stockDrawingsOf?(p: Project | null): ComponentDrawings;
}

export interface DesignAuditStore {
  /**
   * The new findings of the open proposal, per changed container, as the "as it would be" project would have them
   * (rejecting the change that brought a finding removes it). Reads signals, so a component calling it follows the
   * review. Empty with no proposal open.
   */
  proposalDesign(): ProposalDesign;
  /** A container's full audit on the project in view, with the plan's checks (`PLAN_DESIGN_CHECKS`) in the effective drawing mode of the project; `null` with no project. */
  containerDesign(containerId: string): DesignAudit | null;
}

type ByContainer = Map<string, DesignAudit>;

export function createDesignAudit(sources: DesignAuditSources): DesignAuditStore {
  // project -> drawings -> catalog -> container -> audit. WeakMaps: a project or drawings that nobody holds is dropped with its audits.
  const audits = new WeakMap<
    Project,
    WeakMap<ComponentDrawings, WeakMap<ComponentCatalog, ByContainer>>
  >();
  const planAudit = (
    project: Project,
    drawings: ComponentDrawings,
    catalog: ComponentCatalog,
    containerId: string,
  ): DesignAudit => {
    let byDrawings = audits.get(project);
    if (byDrawings === undefined) audits.set(project, (byDrawings = new WeakMap()));
    let byCatalog = byDrawings.get(drawings);
    if (byCatalog === undefined) byDrawings.set(drawings, (byCatalog = new WeakMap()));
    let byContainer = byCatalog.get(catalog);
    if (byContainer === undefined) byCatalog.set(catalog, (byContainer = new Map()));
    const hit = byContainer.get(containerId);
    if (hit !== undefined) return hit;
    const audit = auditContainer(project, containerId, {
      drawings,
      catalog,
      checks: PLAN_DESIGN_CHECKS,
      ...(sources.stockDrawingsOf === undefined
        ? {}
        : { drawStock: sources.stockDrawingsOf }),
    });
    byContainer.set(containerId, audit);
    return audit;
  };

  // The review's answer: one slot, keyed by what it read. The same objects give the same answer object.
  let last:
    { readonly key: readonly unknown[]; readonly design: ProposalDesign } | undefined;

  const sameKey = (a: readonly unknown[], b: readonly unknown[]): boolean =>
    a.every((v, i) => v === b[i]);

  function newsOfProposal(
    before: Project,
    after: Project,
    dBefore: ComponentDrawings,
    dAfter: ComponentDrawings,
    catalog: ComponentCatalog,
  ): ProposalDesign {
    const entries: ProposalDesignEntry[] = [];
    for (const containerId of changedContainers(
      before,
      after,
      changedMarkings(before, after),
    )) {
      const news = containerNews(
        before,
        containerId,
        planAudit(after, dAfter, catalog, containerId),
        () => planAudit(before, dBefore, catalog, containerId),
      );
      if (news.fresh.length > 0 || news.library.length > 0)
        entries.push({ containerId, ...news });
    }
    return entries.length === 0 ? NO_DESIGN : { entries };
  }

  function proposalDesign(): ProposalDesign {
    const before = sources.committed.value;
    const after = sources.preview.value?.project;
    const catalog = sources.catalog.value;
    if (sources.proposalId.value === null || !before || !after) {
      last = undefined; // Nothing is held once the review is closed.
      return NO_DESIGN;
    }
    // The key is the projects and the catalog, not their drawings: the drawing cache holds one project at a time,
    // so asking it for drawings on every read could hand back new objects and miss the memo.
    const key = [before, after, catalog];
    if (last && sameKey(last.key, key)) return last.design;
    const design = newsOfProposal(
      before,
      after,
      sources.drawingsOf(before),
      sources.drawingsOf(after),
      catalog,
    );
    last = { key, design };
    return design;
  }

  function containerDesign(containerId: string): DesignAudit | null {
    const project = sources.shown.value;
    if (!project) return null;
    return planAudit(
      project,
      sources.drawingsOf(project),
      sources.catalog.value,
      containerId,
    );
  }

  return { proposalDesign, containerDesign };
}
