// Messages of the design audit (`src/model/design/audit/`; stage #3637, decision 4): code → template of the
// English text a finding, its hint or a skip says, with `{parameters}`. A finding's code is
// `design.<check>.<variant>` (a hint is `design.<check>.hint…`), a skip's is `design.skip.<reason>`. A word of ours
// that varies (an axis, an edge, a side, one or many) is a variant code, never an English word inside a parameter;
// library data (text samples, token names, the library's own reasons) goes into the parameters as it is.

export const designMessages = {
  // spacing-off-scale: the axis and how many steps are near the gap
  'design.spacing-off-scale.horizontalBoth':
    'The horizontal gap of {gap} units is not a step of the spacing scale; the nearest steps are {below} and {above}.',
  'design.spacing-off-scale.horizontalOne':
    'The horizontal gap of {gap} units is not a step of the spacing scale; the nearest steps are {step}.',
  'design.spacing-off-scale.verticalBoth':
    'The vertical gap of {gap} units is not a step of the spacing scale; the nearest steps are {below} and {above}.',
  'design.spacing-off-scale.verticalOne':
    'The vertical gap of {gap} units is not a step of the spacing scale; the nearest steps are {step}.',
  'design.spacing-off-scale.hintPlaced':
    'Change the gap to the nearest step of the spacing scale.',
  'design.spacing-off-scale.hintSlot':
    'The gap comes from the library slot: pick another value if the type has a field for it, else it is for the library author to fix.',
  // spacing-inconsistent
  'design.spacing-inconsistent.horizontalOne':
    'The horizontal gaps of the group are {gaps} units, and one is a little off the usual {reference}.',
  'design.spacing-inconsistent.horizontalMany':
    'The horizontal gaps of the group are {gaps} units, and {count} are a little off the usual {reference}.',
  'design.spacing-inconsistent.verticalOne':
    'The vertical gaps of the group are {gaps} units, and one is a little off the usual {reference}.',
  'design.spacing-inconsistent.verticalMany':
    'The vertical gaps of the group are {gaps} units, and {count} are a little off the usual {reference}.',
  'design.spacing-inconsistent.hint':
    'Make the gaps of the group all {reference} units, or separate the groups by a clearly larger gap.',
  // spacing-proximity
  'design.spacing-proximity.horizontal':
    'The horizontal space around the group ({outside} units) is only {ratio} times the space inside it ({inside} units), below the {minRatio} the guide asks for.',
  'design.spacing-proximity.vertical':
    'The vertical space around the group ({outside} units) is only {ratio} times the space inside it ({inside} units), below the {minRatio} the guide asks for.',
  'design.spacing-proximity.hint':
    'Increase the space between the groups or reduce the space inside the group, so the group reads as one.',
  // edge-crowded: the side and whether it is a text
  'design.edge-crowded.leftContent':
    'The content is {distance} units from the left edge, closer than the screen margin of {margin} units.',
  'design.edge-crowded.rightContent':
    'The content is {distance} units from the right edge, closer than the screen margin of {margin} units.',
  'design.edge-crowded.leftText':
    'The text "{sample}" is {distance} units from the left edge, closer than the screen margin of {margin} units.',
  'design.edge-crowded.rightText':
    'The text "{sample}" is {distance} units from the right edge, closer than the screen margin of {margin} units.',
  'design.edge-crowded.hintContent':
    'Move the content in to the screen margin of {margin} units, or let it reach the edge.',
  'design.edge-crowded.hintText':
    'Pad the text in to the screen margin of {margin} units.',
  // alignment-near-miss: the edge
  'design.alignment-near-miss.left':
    'The left edge is at {at}, {offset} units off the left line at {line} that {aligned} markings share.',
  'design.alignment-near-miss.center':
    'The center edge is at {at}, {offset} units off the center line at {line} that {aligned} markings share.',
  'design.alignment-near-miss.right':
    'The right edge is at {at}, {offset} units off the right line at {line} that {aligned} markings share.',
  'design.alignment-near-miss.top':
    'The top edge is at {at}, {offset} units off the top line at {line} that {aligned} markings share.',
  'design.alignment-near-miss.middle':
    'The middle edge is at {at}, {offset} units off the middle line at {line} that {aligned} markings share.',
  'design.alignment-near-miss.bottom':
    'The bottom edge is at {at}, {offset} units off the bottom line at {line} that {aligned} markings share.',
  'design.alignment-near-miss.hintLeft':
    'Move the left edge to {line} to line it up, or move it farther away to make the offset deliberate.',
  'design.alignment-near-miss.hintCenter':
    'Move the center edge to {line} to line it up, or move it farther away to make the offset deliberate.',
  'design.alignment-near-miss.hintRight':
    'Move the right edge to {line} to line it up, or move it farther away to make the offset deliberate.',
  'design.alignment-near-miss.hintTop':
    'Move the top edge to {line} to line it up, or move it farther away to make the offset deliberate.',
  'design.alignment-near-miss.hintMiddle':
    'Move the middle edge to {line} to line it up, or move it farther away to make the offset deliberate.',
  'design.alignment-near-miss.hintBottom':
    'Move the bottom edge to {line} to line it up, or move it farther away to make the offset deliberate.',
  // primary-action-count
  'design.primary-action-count.message':
    'The screen has {count} primary actions, more than the {max} the rule allows: {actions}.',
  'design.primary-action-count.hint':
    'Keep one primary action and give the others a lower emphasis (a secondary or ghost style).',
  // contrast-low
  'design.contrast-low.message':
    'The text "{sample}" has a contrast of {ratio}:1 ({text} on {background}), below the {min}:1 the rule asks for.',
  'design.contrast-low.hint':
    'Darken the text or lighten the background until the ratio reaches the minimum; the rule does not cover inactive controls or pure decoration, so if that is what this is, say so in the rationale.',
  // text-too-small
  'design.text-too-small.message':
    'The text "{sample}" is {size} units, below the {min} the rule asks for.',
  'design.text-too-small.hint':
    'Raise the text to at least the minimum size, or use a role of the library that is large enough.',
  // type-scale
  'design.type-scale.count':
    'The screen uses {count} text sizes ({sizes}), more than the {max} the rule allows.',
  'design.type-scale.countHint':
    'Use fewer sizes: map each text to one role of the type scale and drop the sizes in between.',
  'design.type-scale.role':
    'The text "{sample}" is {size} units, which is no size of the library\'s type roles ({sizes}).',
  'design.type-scale.roleHint':
    "Use the size of one of the library's type roles for this text.",
  // The library's own drawing apart (decision 30 of #4002)
  'design.library.sizes':
    'The default drawing of {name} draws the text sizes {sizes}: the screen\'s count of sizes leaves them out.',
  // touch-target-small
  'design.touch-target-small.message':
    'The touch area is {width} x {height} units, below the minimum {minWidth} x {minHeight}.',
  'design.touch-target-small.blocked':
    'The touch area is {width} x {height} units, below the minimum {minWidth} x {minHeight}, and a neighbor is in the way of the minimum circle around it.',
  'design.touch-target-small.hint':
    'Make the control at least as large as the minimum, or give it room around it.',
  // touch-target-overlap
  'design.touch-target-overlap.message':
    "The touch area overlaps a neighbor's by {width} x {height} units.",
  'design.touch-target-overlap.hint':
    'Move the two controls apart so their touch areas do not meet.',
  // overlap
  'design.overlap.message':
    'The component overlaps a sibling by {width} x {height} units, more than the {max} units allowed.',
  'design.overlap.hint':
    'Move the two components apart, or make one of them float over the others on purpose.',
  // contrast-parts-low
  'design.contrast-parts-low.border':
    'The border of the control has a contrast of {ratio}:1 ({color} on {background}), below the {min}:1 the rule asks for.',
  'design.contrast-parts-low.fill':
    'The fill of the control has a contrast of {ratio}:1 ({color} on {background}), below the {min}:1 the rule asks for.',
  'design.contrast-parts-low.icon':
    'The icon of the control has a contrast of {ratio}:1 ({color} on {background}), below the {min}:1 the rule asks for.',
  'design.contrast-parts-low.hint':
    'Darken the border or the icon, or fill the control, until the ratio against what is around it reaches the minimum; the rule does not cover inactive controls or pure decoration, so if that is what this is, say so in the rationale.',
  // accessible-label-missing: the control or one part of it
  'design.accessible-label-missing.control':
    'The control has no accessible name: the field "{key}" is empty.',
  'design.accessible-label-missing.part':
    'The part "{part}" has no accessible name: the field "{key}" is empty.',
  'design.accessible-label-missing.hint':
    'Fill the label so a screen reader can say what the control does.',
  // Skips (decision 6 of #3587)
  'design.skip.no-instances': 'The container has no component instance to audit.',
  'design.skip.off': 'The library "{spec}" turned the rule "{rule}" off: {reason}',
  'design.skip.not-audited':
    'The library "{spec}" asked not to check the rule "{rule}": {reason}',
  'design.skip.backdrop-unknown.one':
    '{count} text sits over a gradient, an image or a blend mode, so the color behind it is unknown and its contrast was not judged.',
  'design.skip.backdrop-unknown.many':
    '{count} texts sit over a gradient, an image or a blend mode, so the color behind them is unknown and their contrast was not judged.',
  'design.skip.parts-backdrop-unknown.one':
    '{count} control sits over a gradient, an image or a blend mode (or paints its border or icon with one), so its contrast against what is around it was not judged.',
  'design.skip.parts-backdrop-unknown.many':
    '{count} controls sit over a gradient, an image or a blend mode (or paint their border or icon with one), so their contrast against what is around them was not judged.',
  'design.skip.unknown-input.actions':
    'The primary actions of the library are unknown: it declares no {input} and none can be inferred from its types. Declare {input} in the specialization; {tool} with {draft} writes it.',
  'design.skip.unknown-input.roles':
    'The type roles of the library are unknown: it declares no {input} and takes no sizes from its tokens, so the sizes of the texts could not be compared with its type scale. Declare {input} in the specialization; {tool} with {draft} writes it.',
} as const;
