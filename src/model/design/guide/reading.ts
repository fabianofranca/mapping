/**
 * The reading chapter of the design guide, "Beyond correctness" (stage #4002, F1, decision 38).
 * The twelve topics say what a screen must not get wrong; this chapter says what makes it good.
 * It is reading: it has no rule ids, no severity, no parameters and no audit, so the twelve
 * topics, the 53 rules and the eight `must` stay as they are. Generic on purpose: it names no
 * library, no design system and no kind of screen. Rendered by `../guideText.ts` after the
 * topics; `get_design_guidance` does not carry it.
 */
export type ReadingSection = {
  readonly title: string;
  readonly text: string;
};

export type ReadingChapter = {
  readonly title: string;
  readonly intro: string;
  readonly sections: readonly ReadingSection[];
};

export const READING_CHAPTER: ReadingChapter = {
  title: 'Beyond correctness',
  intro:
    'A screen can pass every rule above and still look like nobody chose anything. The rules keep a screen from going wrong; they do not make it good, and they cannot, because what makes it good depends on the product, its people and the moment. This chapter is reading, not a rule: it has no ids, nothing here is checked by the audit, and a proposal never fails for ignoring it. Use it to think before you build, and to explain a choice in the rationale.',
  sections: [
    {
      title: 'Visual identity',
      text: 'A product looks like itself because a few decisions repeat: one family of shapes (sharp or soft corners), one way of using color (a main color that means one thing, a few neutrals, an accent kept for what matters), one rhythm of space and one voice in the text. Read what the library and the rest of the project already do before you decide anything: the colors and shapes of its tokens, the radius and padding of its components, the words on its buttons. Follow them, even when you would choose differently, and say so in the rationale. When the project has no identity yet, pick few decisions and repeat them on every screen: two corner sizes used everywhere read as a style, six used once each read as noise. A piece that the library lacks (see "When the library lacks something" in the agent guide) is best when it looks as if the library had made it: take its colors from the tokens by name, and its corners and spacing from the components next to it.',
    },
    {
      title: 'Emphasis',
      text: 'Emphasis is a budget. Size, weight, color, contrast, space and position all draw the eye, and each one spent on an item is taken from the others. If a title, a number, a button and a badge are all loud, the person does not know where to start; if one is loud and the rest quiet, the order of reading makes itself. Decide first what the person has to see in the first second, what they need next, and what they only need when they look for it, then give each level its own, distinct treatment, using as few means as possible. Space often says more than weight: a group set apart from the rest is read as one thing. Before you add emphasis, check whether you can lower the emphasis of something else. The quiet parts of a screen are what make the loud one visible.',
    },
    {
      title: 'Data visualization',
      text: 'A chart answers one question, so write the question before you draw it: what changed, which is largest, how the parts add up, how two things relate. The question picks the form: a line for change over time, bars for comparing amounts, a single large number with its change for a figure that matters on its own. Start the length of a bar at zero, label the series directly instead of through a distant legend, show the unit and the period, and keep the scale the same where charts are compared. Use color to separate or to highlight, not to decorate: one color for the series that matters and a muted one for the rest says more than six equal ones, and a color alone is never the only way to tell two series apart. Show the real numbers the person will act on (the latest value, the peak), and give an empty or loading chart its own state, not a blank space. When the library has no chart, a small piece of your own (see the agent guide) is better than a plain rectangle with a free annotation, because its data stays in the annotation and the drawing follows it.',
    },
    {
      title: 'Journeys across screens',
      text: 'A screen is one moment of a path. Before you build one, say where the person comes from, what they want to do here and where they go next: the screens before and after it are part of its design. Keep the same thing in the same place and with the same name from one screen to the next, so the person learns the product once. Show where they are and how to go back, make the main way forward the most visible action, and keep the path short: each extra step and each choice that could wait is a place where people leave. Think of the states of the path as well as of the screens: what happens the first time, with no data, after a failure, and when the work is done. In Mapping, draw the path with arrows between the markings or the containers, and put the states of one screen in containers linked by `variantOf`, so a reader can follow the journey and not only see its pieces.',
    },
  ],
};
