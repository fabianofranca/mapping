/**
 * The twelve design topics (stage #3585, decision 1). Fixed in the format: a new topic is a new
 * specialization `formatVersion`, because `design.rules[].topic` and `documents[].topics` validate
 * against this list. Pure data, no browser API.
 */
export const DESIGN_TOPICS = [
  { id: 'spacing', name: 'Spacing' },
  { id: 'alignment', name: 'Alignment' },
  { id: 'hierarchy', name: 'Hierarchy' },
  { id: 'typography', name: 'Typography' },
  { id: 'color', name: 'Color and contrast' },
  { id: 'layout', name: 'Layout and density' },
  { id: 'components', name: 'Components' },
  { id: 'forms', name: 'Forms' },
  { id: 'states', name: 'States' },
  { id: 'navigation', name: 'Navigation' },
  { id: 'content', name: 'Content' },
  { id: 'accessibility', name: 'Accessibility' },
] as const;

export type DesignTopicId = (typeof DESIGN_TOPICS)[number]['id'];

export const DESIGN_TOPIC_IDS: readonly DesignTopicId[] = DESIGN_TOPICS.map((t) => t.id);
