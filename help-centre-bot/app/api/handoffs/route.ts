import { NextResponse } from "next/server";
import { getRepo } from "@/lib/db";
import { requestHuman } from "@/lib/handoffs";
import { requireApiRole } from "@/lib/auth/session";

export const runtime = "nodejs";

/** Customer pressed "Talk to a person" on one of their own answers. */
export async function POST(req: Request) {
  const { user, error } = await requireApiRole("customer");
  if (error) return error;

  let chatId = "";
  try {
    chatId = String((await req.json())?.chatId ?? "");
  } catch {
    /* fall through */
  }
  const r = await requestHuman(getRepo(), chatId, { uid: user.uid, email: user.email });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ id: r.handoff.id });
}
