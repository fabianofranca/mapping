You compare two drawings of one component and score how faithful the second one is to the first. Work from the files below, which are in your working folder; read them with your file reading tool.

The component: {{name}}.

The files:

{{files}}

`reference-<mode>.png` is the drawing to match, one per mode. `candidate-<mode>.png` is the drawing to judge, in the same modes. Where a mode has no file, it was not drawn: score what you can see.

The rubric is in `rubric.json`: each criterion has what earns 2, 1 and 0 points. Score these criteria, each 0, 1 or 2: {{criteria}}.

Judge only what the drawings show. Give one short sentence of reason per criterion.

Answer with JSON only, no text before or after it, in this shape:

{"scores": {"<criterion id>": {"score": 0, "reason": "<one sentence>"}}}
