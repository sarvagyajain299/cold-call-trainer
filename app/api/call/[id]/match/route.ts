import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, sqlite } from "@/lib/db";
import { sessions } from "@/db/schema";
import { liveEntries } from "@/lib/answerBank";
import { getAnswerBank } from "@/lib/sheetData";
import { MAX_LOOKUPS_PER_CALL, pickAnswer } from "@/lib/liveLookup";

const body = z.object({ text: z.string().trim().min(1).max(2000) });

/** Live fallback: which saved answer fits what the prospect just said. Always answers 200 so the call never breaks. */
export async function POST(request: Request, ctx: RouteContext<"/api/call/[id]/match">) {
  const { id } = await ctx.params;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ key: null });

  const session = db.select({ presetId: sessions.presetId }).from(sessions).where(eq(sessions.id, id)).get();
  if (!session) return Response.json({ key: null });

  const used = sqlite.prepare("SELECT COUNT(*) AS n FROM llm_usage WHERE session_id = ? AND kind = 'live_match'").get(id) as { n: number };
  if (used.n >= MAX_LOOKUPS_PER_CALL) return Response.json({ key: null, capped: true });

  const { key } = await pickAnswer(id, parsed.data.text, liveEntries(getAnswerBank(session.presetId)));
  return Response.json({ key });
}
