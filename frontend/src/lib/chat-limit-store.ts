import "server-only";

import { chatLimitRules, firstExceeded } from "@/lib/chat-limit";
import { connectDB } from "@/lib/db";
import { isReadOnlyOrg } from "@/lib/read-only";
import type { SafeUser } from "@/models/user";
import { ChatRequest } from "@/models/chat-request";

/**
 * Count this question against the user's chat limits. Returns the refusal message if a limit is
 * reached (and records nothing), otherwise records the question and returns null. `ip` comes
 * from clientIp(), read by the caller, so this has no dependency on the request.
 *
 * Count-then-insert isn't atomic: requests racing in the same instant can overshoot a limit by a
 * few. That's acceptable for abuse protection (a hard limit would need a counter document updated
 * with $inc), and a refused question is not recorded, so waiting always works.
 */
export async function checkChatLimit(user: SafeUser, ip: string | null): Promise<string | null> {
  const rules = chatLimitRules(user, ip, isReadOnlyOrg(user.organizationId));
  await connectDB();
  const now = Date.now();
  const counts = await Promise.all(
    rules.map((rule) =>
      ChatRequest.countDocuments({ key: rule.key, createdAt: { $gt: new Date(now - rule.windowSeconds * 1000) } }),
    ),
  );
  const exceeded = firstExceeded(rules, counts);
  if (exceeded) return exceeded.message;
  await ChatRequest.insertMany(
    rules.map((rule) => ({ key: rule.key, createdAt: new Date(now), expireAt: new Date(now + rule.windowSeconds * 1000) })),
  );
  return null;
}
