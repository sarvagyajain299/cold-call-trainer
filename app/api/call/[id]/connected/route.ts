import { z } from "zod";
import { noteCallStarted } from "@/lib/costStore";

const body = z.object({ conversationId: z.string().min(1).max(200) });

// Remembers which ElevenLabs conversation this call is, so its cost can be found even if the tab closes mid-call.
export async function POST(request: Request, ctx: RouteContext<"/api/call/[id]/connected">) {
  const { id } = await ctx.params;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "conversationId required" }, { status: 400 });

  noteCallStarted(id, parsed.data.conversationId);
  return Response.json({ ok: true });
}
