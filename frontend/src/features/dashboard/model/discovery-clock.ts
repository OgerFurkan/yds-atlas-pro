import { timeZone as fallbackZone } from "@/shared/lib/istanbul-date";

export function discoveryTimeZone(candidate?: string) {
  if (!candidate || candidate.length > 80 || !/^[a-z][a-z0-9_+/-]*$/i.test(candidate))
    return fallbackZone;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: candidate }).resolvedOptions().timeZone;
  } catch {
    return fallbackZone;
  }
}

export function deviceTimeZone() {
  try {
    return discoveryTimeZone(new Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return fallbackZone;
  }
}

export function discoveryDayFormatter(timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (instant: number) => formatter.format(instant);
}

export function nextDiscoveryMidnight(now: number, dayAt: (instant: number) => string) {
  const day = dayAt(now);
  let lower = now;
  let upper = now + 48 * 60 * 60 * 1000;
  while (upper - lower > 1) {
    const midpoint = lower + Math.floor((upper - lower) / 2);
    if (dayAt(midpoint) > day) upper = midpoint;
    else lower = midpoint;
  }
  return upper;
}

export function discoveryCountdown(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}
