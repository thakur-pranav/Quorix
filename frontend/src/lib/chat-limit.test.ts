import { describe, expect, it } from "vitest";

import {
  chatLimitRules,
  clientIp,
  DEMO_DAILY_MESSAGE,
  firstExceeded,
  MAX_CHAT_PER_WINDOW,
  MAX_DEMO_CHAT_PER_DAY,
  TOO_FAST_MESSAGE,
} from "@/lib/chat-limit";

const user = { id: "u1", organizationId: "org_a" };
const demo = { id: "demo1", organizationId: "org_demo" };

function fakeHeaders(values: Record<string, string>) {
  return { get: (name: string) => values[name] ?? null };
}

describe("chatLimitRules", () => {
  it("limits a normal account per user, whatever its IP", () => {
    const fromHome = chatLimitRules(user, "1.1.1.1", false);
    const fromWork = chatLimitRules(user, "2.2.2.2", false);
    expect(fromHome).toHaveLength(1);
    expect(fromHome[0].key).toBe(fromWork[0].key); // same user = same budget
  });

  it("splits the shared demo account by IP, under one daily ceiling", () => {
    const [visitorA, dailyA] = chatLimitRules(demo, "1.1.1.1", true);
    const [visitorB, dailyB] = chatLimitRules(demo, "2.2.2.2", true);
    expect(visitorA.key).not.toBe(visitorB.key); // one abuser doesn't block other visitors
    expect(dailyA.key).toBe(dailyB.key); // but everyone shares the daily ceiling
    expect(dailyA.max).toBe(MAX_DEMO_CHAT_PER_DAY);
  });
});

describe("firstExceeded", () => {
  const rules = chatLimitRules(demo, "1.1.1.1", true);

  it("allows the last question under each limit", () => {
    expect(firstExceeded(rules, [MAX_CHAT_PER_WINDOW - 1, MAX_DEMO_CHAT_PER_DAY - 1])).toBeNull();
  });

  it("refuses at the visitor limit, with the 'too fast' message", () => {
    expect(firstExceeded(rules, [MAX_CHAT_PER_WINDOW, 0])?.message).toBe(TOO_FAST_MESSAGE);
  });

  it("refuses at the daily demo ceiling even for a fresh visitor", () => {
    expect(firstExceeded(rules, [0, MAX_DEMO_CHAT_PER_DAY])?.message).toBe(DEMO_DAILY_MESSAGE);
  });
});

describe("clientIp", () => {
  it("takes the first x-forwarded-for entry (the client, not the proxies)", () => {
    expect(clientIp(fakeHeaders({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" }))).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip, then to null", () => {
    expect(clientIp(fakeHeaders({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(fakeHeaders({}))).toBeNull();
  });
});
