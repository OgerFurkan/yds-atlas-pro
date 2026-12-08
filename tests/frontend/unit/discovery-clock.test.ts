import { expect, test } from "bun:test";
import {
  discoveryCountdown,
  discoveryDayFormatter,
  discoveryTimeZone,
  nextDiscoveryMidnight,
} from "../../../frontend/src/features/dashboard/model/discovery-clock";

test("discovery uses civil midnights across time zones and DST without changing the shared date contract", () => {
  for (const [zone, from, next, hours] of [
    ["Europe/Istanbul", "2026-12-01T21:00:00Z", "2026-12-02T21:00:00Z", 24],
    ["Europe/London", "2026-03-29T00:00:00Z", "2026-03-29T23:00:00Z", 23],
    ["Europe/London", "2026-10-24T23:00:00Z", "2026-10-26T00:00:00Z", 25],
    ["America/New_York", "2026-03-08T05:00:00Z", "2026-03-09T04:00:00Z", 23],
    ["America/New_York", "2026-11-01T04:00:00Z", "2026-11-02T05:00:00Z", 25],
  ] as const) {
    const dayAt = discoveryDayFormatter(discoveryTimeZone(zone));
    const date = Date.parse(from);
    const end = nextDiscoveryMidnight(date, dayAt);
    expect(end).toBe(Date.parse(next));
    expect(discoveryCountdown((end - date) / 1000)).toBe(`${hours}:00:00`);
    expect(dayAt(end - 1)).toBe(dayAt(date));
    expect(dayAt(end)).not.toBe(dayAt(date));
  }
  expect(discoveryTimeZone("Invalid/Zone")).toBe("Europe/Istanbul");
  expect(discoveryTimeZone("+01:00")).toBe("Europe/Istanbul");
  expect(discoveryTimeZone()).toBe("Europe/Istanbul");
  expect(discoveryCountdown(0)).toBe("00:00:00");
  const instant = Date.parse("2026-12-01T22:30:00Z");
  expect(discoveryDayFormatter("Europe/Istanbul")(instant)).toBe("2026-12-02");
  expect(discoveryDayFormatter("America/New_York")(instant)).toBe("2026-12-01");
});
