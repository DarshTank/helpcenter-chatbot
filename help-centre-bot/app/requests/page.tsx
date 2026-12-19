import { requirePageRole } from "@/lib/auth/session";
import { getRepo } from "@/lib/db";
import { customerView } from "@/lib/handoffs";

export const dynamic = "force-dynamic";

export default async function MyRequestsPage() {
  const user = await requirePageRole("customer");
  // Only this customer's own handoffs, and only the customer-facing fields.
  const requests = (await getRepo().listHandoffsByCustomer(user.uid)).map(customerView);

  return (
    <div className="report narrow">
      <p className="eyebrow">My requests</p>
      <h1>Questions passed to our team</h1>
      <p className="lede">
        When the help centre can&rsquo;t fully answer you, or you ask for a person, the question comes here. Our team&rsquo;s
        reply appears below.
      </p>
      {requests.length === 0 ? (
        <p className="muted">You have no requests yet.</p>
      ) : (
        <ol className="requests">
          {requests.map((r) => (
            <li key={r.id} className={r.state}>
              <p className="eyebrow">
                <span className="mono">{r.id}</span> · {new Date(r.createdAt).toLocaleString("en-IN")} ·{" "}
                <span className={`pill ${r.state === "resolved" ? "ok" : "warn"}`}>{r.state === "resolved" ? "Answered by our team" : "Waiting for our team"}</span>
              </p>
              <h2>&ldquo;{r.question}&rdquo;</h2>
              <div className="req-bot">
                <span className="eyebrow">The bot said</span>
                <p>{r.botAnswer}</p>
              </div>
              {r.agentReply && (
                <div className="req-agent">
                  <span className="eyebrow">Our team replied{r.resolvedAt ? ` · ${new Date(r.resolvedAt).toLocaleString("en-IN")}` : ""}</span>
                  <p>{r.agentReply}</p>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
