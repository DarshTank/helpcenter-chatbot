"use server";

import { revalidatePath } from "next/cache";
import { requireActionRole } from "@/lib/auth/session";
import { getRepo } from "@/lib/db";
import { reopenHandoff, resolveHandoff } from "@/lib/handoffs";

// Server actions are plain POST endpoints: each one checks the role itself.

export async function resolveAction(formData: FormData) {
  const agent = await requireActionRole("agent");
  const id = String(formData.get("id") ?? "");
  const reply = String(formData.get("reply") ?? "");
  const articles = formData.getAll("articles").map(String);
  if (!id || !reply.trim()) return;
  await resolveHandoff(getRepo(), id, { uid: agent.uid, email: agent.email }, reply, articles);
  revalidatePath("/", "layout");
}

export async function reopenAction(formData: FormData) {
  await requireActionRole("agent");
  const id = String(formData.get("id") ?? "");
  if (id) await reopenHandoff(getRepo(), id);
  revalidatePath("/", "layout");
}
