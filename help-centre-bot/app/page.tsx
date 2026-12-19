import { ChatClient } from "@/components/ChatClient";
import { requirePageRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AskPage() {
  const user = await requirePageRole("customer");
  return <ChatClient firstName={user.name?.split(" ")[0]} />;
}
