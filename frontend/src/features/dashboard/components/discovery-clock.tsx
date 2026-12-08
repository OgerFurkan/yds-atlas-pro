import { Clock3 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  deviceTimeZone,
  discoveryCountdown,
  discoveryDayFormatter,
  nextDiscoveryMidnight,
} from "../model/discovery-clock";

function secondsUntil(now: number, midnight: number) {
  return Math.max(0, Math.ceil((midnight - now) / 1000));
}

export function DiscoveryClock({
  onDay,
}: {
  onDay: (date: { day: string; zone: string }) => void;
}) {
  const { t } = useTranslation();
  const [seconds, setSeconds] = useState(() => {
    const now = Date.now();
    return secondsUntil(now, nextDiscoveryMidnight(now, discoveryDayFormatter(deviceTimeZone())));
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let zone = deviceTimeZone();
    let dayAt = discoveryDayFormatter(zone);
    let day = "";
    let midnight = 0;
    function tick() {
      clearTimeout(timer);
      const now = Date.now();
      const device = deviceTimeZone();
      const zoneChanged = device !== zone;
      if (zoneChanged) {
        zone = device;
        dayAt = discoveryDayFormatter(zone);
        midnight = 0;
      }
      const active = dayAt(now);
      if (active !== day || now >= midnight) {
        day = active;
        midnight = nextDiscoveryMidnight(now, dayAt);
        onDay({ day, zone });
      }
      setSeconds(secondsUntil(now, midnight));
      if (!document.hidden) timer = setTimeout(tick, 1000 - (now % 1000));
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [onDay]);
  return (
    <p
      className="atlas-discovery__countdown"
      role="timer"
      aria-label={t("discovery.next")}
      aria-live="off"
    >
      <Clock3 size={15} aria-hidden="true" />
      <span className="atlas-discovery__countdown-label">{t("discovery.next")}</span>
      <time dateTime={`PT${seconds}S`}>{discoveryCountdown(seconds)}</time>
    </p>
  );
}
