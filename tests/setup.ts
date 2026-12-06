// Most tests exercise the model-drawing and repair loop with canned answers, so they turn off code drawing and the
// architect review unless a test opts in (tests/fromSpec.test.ts, tests/review.test.ts set them explicitly).
process.env.CODE_DRAWN_TYPES ??= "";
process.env.REVIEW_ROUNDS ??= "0";
