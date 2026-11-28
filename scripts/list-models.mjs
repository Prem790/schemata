// Lists the Gemini models your API key can use for text generation.
// Run: npm run models   (reads GEMINI_API_KEY from .env)
import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error("GEMINI_API_KEY is not set in .env");
  process.exit(1);
}
const ai = new GoogleGenAI({ apiKey });
const pager = await ai.models.list();
const rows = [];
for await (const m of pager) {
  if (!m.supportedActions?.includes("generateContent")) continue;
  rows.push(`${m.name?.replace("models/", "").padEnd(40)} ${m.displayName ?? ""}`);
}
console.log(rows.sort().join("\n"));
