/** A bounded preview derived from a turn already in the browser. */
export function preview(question: string, answer: string) {
  const q = question.slice(0, 300);
  return ("Q: " + q + "\nA: " + answer).slice(0, 664);
}

type Turn = {
  eventId?: string;
  question: string;
  answer: { text: string };
  proof?: string;
};
export function askBody(
  body: {
    owner: string;
    name: string;
    sha: string;
    question?: string;
    turnstile_token?: string;
  },
  turns: Turn[],
  signed: boolean,
) {
  const recent = body.question
    ? turns
        .slice(-3)
        .reverse()
        .flatMap((turn) => {
          if (!turn?.eventId) return [];
          const item: { eventId: string; text?: string; proof?: string } = {
            eventId: turn.eventId,
          };
          if (!signed) {
            if (
              !turn.proof ||
              typeof turn.question !== "string" ||
              typeof turn.answer?.text !== "string"
            )
              return [];
            item.text = preview(turn.question, turn.answer.text);
            item.proof = turn.proof;
          }
          return [item];
        })
    : [];
  // Leave room for the challenge token and multibyte text within the route's existing byte limit.
  while (recent.length) {
    const json = JSON.stringify({ ...body, recent });
    if (new TextEncoder().encode(json).length <= 8192) return json;
    recent.pop();
  }
  return JSON.stringify(body);
}
