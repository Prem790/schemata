/**
 * A real question and answer about psf/requests, word for word: asked through the app's Ask on 23 December 2026 with a
 * live model (the mock provider can't write it: it always answers "Mock answer based on the selected source."). Replace
 * both together, and only with another real answer.
 */
export const ANSWER = {
  question: "Which function forwards a prepared HTTP request from a session to its adapter?",
  text: "The function is `Session.send`, which forwards the prepared request to the adapter via `adapter.send(...)` in `src/requests/sessions.py`.",
  paths: ["src/requests/sessions.py"],
};
