import { refreshPendingVoice } from "@/lib/costStore";

// Swaps voice estimates for ElevenLabs' real figures, if they are ready. Looking them up is free.
export async function POST() {
  return Response.json(await refreshPendingVoice());
}
