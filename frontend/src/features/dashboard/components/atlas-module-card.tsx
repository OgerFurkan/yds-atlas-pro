// Spotlight adapted from Magic UI Magic Card (MIT). See docs/third-party/magic-ui.md.
import { ChevronRight, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { NumberTicker } from "@/shared/ui/number-ticker";

export function AtlasModuleCard({
  label,
  value,
  loading,
  hint,
  tone,
  icon: Icon,
  image,
  onClick,
}: {
  label: string;
  value: number | null;
  loading: boolean;
  hint: string;
  tone: "neutral" | "amber" | "blue" | "green";
  icon: LucideIcon;
  image: { src: string; width: number; height: number };
  onClick?: () => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <button
      type="button"
      className="focused-module"
      data-tone={tone}
      onClick={onClick}
      disabled={!onClick}
      onPointerMove={(event) => {
        if (
          event.pointerType !== "mouse" ||
          !matchMedia(
            "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
          ).matches ||
          document.hidden
        )
          return;
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty(
          "--atlas-spotlight-x",
          `${event.clientX - rect.left}px`,
        );
        event.currentTarget.style.setProperty(
          "--atlas-spotlight-y",
          `${event.clientY - rect.top}px`,
        );
      }}
    >
      <span className="focused-module__spotlight" aria-hidden="true" />
      <span className="focused-module__heading">
        <Icon size={23} aria-hidden="true" />
        <span>{label}</span>
        <ChevronRight className="ml-auto shrink-0" size={17} aria-hidden="true" />
      </span>
      <span className="focused-module__body">
        <span className="focused-module__details">
          <strong>
            {loading && value === null ? (
              <span className="focused-goal__skeleton h-[0.75em] w-[1.55em]" aria-hidden="true" />
            ) : value === null ? (
              <>
                <span aria-hidden="true">—</span>
                <span className="sr-only">{t("dashboard.countUnavailable")}</span>
              </>
            ) : (
              <NumberTicker value={value} locale={i18n.language} />
            )}
          </strong>
          <span>{hint}</span>
        </span>
        <img className="focused-module__art" {...image} alt="" loading="lazy" decoding="async" />
      </span>
    </button>
  );
}
