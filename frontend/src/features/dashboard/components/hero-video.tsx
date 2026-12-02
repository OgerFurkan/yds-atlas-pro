import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";

export function HeroVideo({ visible, reduced }: { visible: boolean; reduced: boolean }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [preference, setPreference] = useState<boolean>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const requested = preference ?? !reduced;
  const shouldPlay = visible && requested && !failed;
  const staticForMotion = reduced && preference === undefined;

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    if (!shouldPlay) {
      player.pause();
      return;
    }
    let current = true;
    void player.play().catch((error: unknown) => {
      if (current && (!(error instanceof DOMException) || error.name !== "AbortError")) {
        setFailed(true);
      }
    });
    return () => {
      current = false;
    };
  }, [shouldPlay]);

  if (failed) return null;

  return (
    <>
      <video
        ref={video}
        className="focused-scene__video"
        data-ready={ready && !staticForMotion}
        src={
          !staticForMotion && (requested || ready)
            ? "/brand/atlas-hero-study-60fps.webm"
            : undefined
        }
        tabIndex={-1}
        aria-hidden="true"
        preload={requested && visible ? "auto" : "none"}
        autoPlay={shouldPlay}
        loop
        muted
        playsInline
        onPlaying={() => setReady(true)}
        onError={() => setFailed(true)}
      />
      <Button
        type="button"
        className="focused-scene__playback"
        size="icon"
        variant="ghost"
        aria-label={t(requested ? "companion.pauseAnimation" : "companion.playAnimation")}
        onClick={() => setPreference(!requested)}
      >
        {requested ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
      </Button>
    </>
  );
}
