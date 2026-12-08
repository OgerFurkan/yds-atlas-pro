import { Flame } from "lucide-react";

export function StreakFlame({ size = 16 }: { size?: number }) {
  return <Flame className="streak-flame" size={size} aria-hidden="true" />;
}
