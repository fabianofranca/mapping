You review one screen that another agent built from a brief, and you score it against a rubric. Work from the files below, which are in your working folder; read them with your file reading tool.

The brief:

{{brief}}

The files:

{{files}}

The rubric is in `rubric.json`: each criterion has what earns 2, 1 and 0 points. Score these criteria, each 0, 1 or 2: {{criteria}}.

{{states}}

Judge only what the drawings, the operations and the description show; the library's component list tells you which types exist for each job. Give one short sentence of reason per criterion.

Answer with JSON only, no text before or after it, in this shape:

{"scores": {"<criterion id>": {"score": 0, "reason": "<one sentence>"}}}
