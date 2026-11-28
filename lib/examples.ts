// The sample request from the assignment, used by the "Use example" button and in tests.
export const SEBI_EXAMPLE = {
  prompt: `I am working on a compliance monitoring solution which will pull in the latest circulars from SEBI and parse them. Once it is parsed into a table of clauses, you will need to extract the following information:
1. The new compliance requirements proposed by the regulator
2. Gap analysis with my existing compliance setup
3. The impact of these new compliance requirements on my organization at an IT and operational level`,
  diagram_types: ["sequential", "component"],
};

/** One-click examples for the empty chat screen. */
export const EXAMPLES: { title: string; prompt: string; types: string[] }[] = [
  {
    title: "SEBI compliance monitoring",
    prompt: SEBI_EXAMPLE.prompt,
    types: ["component", "sequence"],
  },
  {
    title: "Food delivery platform",
    prompt:
      "Build a food delivery platform: customers browse restaurants and place orders, restaurants accept and prepare them, riders are assigned automatically and deliver, payments go through Razorpay, and customers get live order tracking and notifications.",
    types: ["component", "sequence", "usecase", "activity"],
  },
  {
    title: "Library system",
    prompt:
      "A library system where members borrow and return books, reservations queue up when a book is out, and overdue loans get daily fines and email reminders.",
    types: ["class", "state"],
  },
];
