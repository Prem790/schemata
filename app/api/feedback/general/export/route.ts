import { isAdminEmail } from "@/lib/admin";
import { siteFeedback } from "@/lib/feedback/site";
import { currentUser } from "@/lib/session";

function cell(value: unknown) {
  let text = String(value ?? "");
  if (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export async function GET(req: Request) {
  if (!isAdminEmail((await currentUser(req))?.email))
    return new Response(null, { status: 403 });
  const rows = await siteFeedback(null);
  const csv = [
    "created_at,rating,message,path,email,user_agent",
    ...rows.map((r) =>
      [
        r.created_at.toISOString(),
        r.rating,
        r.message,
        r.path,
        r.email,
        r.user_agent,
      ]
        .map(cell)
        .join(","),
    ),
  ].join("\r\n");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="site-feedback.csv"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
