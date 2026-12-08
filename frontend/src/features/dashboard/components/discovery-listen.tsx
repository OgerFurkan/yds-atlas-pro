import { ChevronDown, Square, Volume2 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { usePronunciation } from "@/shared/hooks/use-pronunciation";
import type { Accent } from "@/shared/lib/pronunciation-player";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";

const storageKey = "atlas-discovery-accent";
const accentEvent = "atlas-discovery-accent-change";
let sessionAccent: Accent | undefined;

function preferredAccent(): Accent {
  if (sessionAccent) return sessionAccent;
  try {
    return localStorage.getItem(storageKey) === "US" ? "US" : "UK";
  } catch {
    return "UK";
  }
}

function subscribeAccent(update: () => void) {
  function synchronize(event: StorageEvent) {
    if (event.key !== null && event.key !== storageKey) return;
    sessionAccent = undefined;
    update();
  }
  window.addEventListener(accentEvent, update);
  window.addEventListener("storage", synchronize);
  return () => {
    window.removeEventListener(accentEvent, update);
    window.removeEventListener("storage", synchronize);
  };
}

function saveAccent(accent: Accent) {
  sessionAccent = accent;
  try {
    localStorage.setItem(storageKey, accent);
  } catch {
    // The same-page choice remains active when storage is unavailable.
  }
  window.dispatchEvent(new Event(accentEvent));
}

export function Listen({ term }: { term: string }) {
  const { t } = useTranslation();
  const accent = useSyncExternalStore<Accent>(subscribeAccent, preferredAccent, () => "UK");
  const speech = usePronunciation(term, undefined, undefined, accent);
  const current = speech.pending ?? speech.active;
  const selected = current ?? accent;
  const label = t(selected === "UK" ? "discovery.britishEnglish" : "discovery.americanEnglish");
  const state = speech.state;
  const message =
    state.status === "error"
      ? t(`discovery.audio.${state.reason}`, { accent: state.accent })
      : t(`discovery.audio.${state.status}`);
  return (
    <div className="atlas-discovery-card__speech" data-audio-state={state.status}>
      <div className="atlas-discovery-card__speech-controls">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={t(current ? "discovery.stopSpeechAccent" : "discovery.speakAccent", {
            label,
          })}
          aria-pressed={Boolean(speech.active)}
          onClick={() => void speech.play(selected)}
        >
          {current ? <Square aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          <span>
            {t(
              speech.pending
                ? "discovery.speechWait"
                : current
                  ? "discovery.stopListening"
                  : "discovery.listen",
            )}
          </span>
        </Button>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("discovery.changeAccent", {
                label: t(
                  accent === "UK" ? "discovery.britishEnglish" : "discovery.americanEnglish",
                ),
              })}
            >
              {accent}{" "}
              <ChevronDown aria-hidden="true" className="atlas-discovery-card__speech-chevron" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="atlas-discovery-pronunciation-menu"
            align="end"
            collisionPadding={12}
          >
            <DropdownMenuRadioGroup
              value={accent}
              onValueChange={(choice) => {
                if (choice === "UK" || choice === "US") saveAccent(choice);
              }}
            >
              <DropdownMenuRadioItem value="UK">
                {t("discovery.britishEnglish")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="US">
                {t("discovery.americanEnglish")}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <p
        role="status"
        data-audio-error={state.status === "error" || undefined}
        className={state.status === "error" ? "atlas-discovery-card__speech-error" : "sr-only"}
      >
        {message}
      </p>
    </div>
  );
}
