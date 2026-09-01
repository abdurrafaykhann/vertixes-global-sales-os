import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { z } from "zod";
import { getOutreachTraining, setOutreachTraining } from "@/server/services/settings";

const trainingSchema = z.object({
  toneNotes: z.string().max(1000),
  signOff: z.string().min(1).max(300),
  wordCountMin: z.number().int().min(20).max(400),
  wordCountMax: z.number().int().min(20).max(400),
  extraBannedPhrases: z.array(z.string().min(1)).max(50),
  customInstructions: z.string().max(2000),
});

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const config = await getOutreachTraining();
  return NextResponse.json(config);
}

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = trainingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  if (parsed.data.wordCountMin >= parsed.data.wordCountMax) {
    return NextResponse.json({ error: "Minimum word count must be less than the maximum." }, { status: 400 });
  }

  const config = await setOutreachTraining(parsed.data, session.user.id);
  return NextResponse.json(config);
}
