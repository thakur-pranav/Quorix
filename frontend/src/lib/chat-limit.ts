/**
 * Chat rate limits: which limits apply to a question, and whether one is exceeded. Pure functions
 * (no database, no request), so the policy is unit-tested; chat-limit-store.ts does the counting.
 *
 * Every answer above the confidence threshold is an LLM call, so unlimited chat lets one script
 * use up the LLM provider's daily quota and break answers for everyone. Two layers:
 * - per visitor: a burst limit. The demo is one shared account, so there "visitor" means the user
 *   AND their IP; per user alone, one abuser would lock every demo visitor out.
 * - per demo organization per day: a ceiling for everyone combined, which also bounds a visitor
 *   who rotates IPs to dodge the first layer.
 */

export const CHAT_WINDOW_SECONDS = 10 * 60;
export const MAX_CHAT_PER_WINDOW = 20;
export const DEMO_WINDOW_SECONDS = 24 * 60 * 60;
export const MAX_DEMO_CHAT_PER_DAY = 300;

export const TOO_FAST_MESSAGE = "You're asking quickly. Please wait a few minutes and try again.";
export const DEMO_DAILY_MESSAGE =
  "The demo has reached its question limit for today. Sign up to ask about your own docs.";

export type ChatLimitRule = { key: string; windowSeconds: number; max: number; message: string };

export function chatLimitRules(
  user: { id: string; organizationId: string },
  ip: string | null,
  readOnly: boolean,
): ChatLimitRule[] {
  if (!readOnly) {
    return [{ key: `user:${user.id}`, windowSeconds: CHAT_WINDOW_SECONDS, max: MAX_CHAT_PER_WINDOW, message: TOO_FAST_MESSAGE }];
  }
  return [
    { key: `demo:${user.id}:${ip ?? "unknown"}`, windowSeconds: CHAT_WINDOW_SECONDS, max: MAX_CHAT_PER_WINDOW, message: TOO_FAST_MESSAGE },
    { key: `org:${user.organizationId}`, windowSeconds: DEMO_WINDOW_SECONDS, max: MAX_DEMO_CHAT_PER_DAY, message: DEMO_DAILY_MESSAGE },
  ];
}

/** The first rule whose count in its window has reached its maximum, or null if all allow one more. */
export function firstExceeded(rules: ChatLimitRule[], counts: number[]): ChatLimitRule | null {
  return rules.find((rule, i) => counts[i] >= rule.max) ?? null;
}

/**
 * The visitor's IP from the proxy headers: the first x-forwarded-for entry (the client; later
 * entries are proxies), else x-real-ip. Trustworthy on Vercel, which sets these headers itself and
 * replaces any client-sent value. On a host that passes them through, a client could fake its IP:
 * that only weakens the per-visitor layer, and the daily demo ceiling still holds.
 */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return headers.get("x-real-ip")?.trim() || null;
}
