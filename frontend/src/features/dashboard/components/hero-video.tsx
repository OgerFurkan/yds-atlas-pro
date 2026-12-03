import { Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import {
  packedHeroPath,
  readPackedHero,
  renderPackedHero,
  usesPackedHeroVideo,
} from "./hero-alpha-video";

const webm = "/brand/atlas-hero-study-60fps.webm";

export function HeroVideo({ visible, reduced }: { visible: boolean; reduced: boolean }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [packed] = useState(() => usesPackedHeroVideo());
  const [preference, setPreference] = useState<boolean>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [readMedia, setReadMedia] = useState(false);
  const [localMedia, setLocalMedia] = useState<string>();
  const requested = preference ?? !reduced;
  const shouldPlay = visible && requested && !failed;
  const staticForMotion = reduced && preference === undefined;
  const source =
    !failed && !staticForMotion && (shouldPlay || ready)
      ? packed
        ? readMedia
          ? localMedia
          : packedHeroPath
        : webm
      : undefined;

  const mediaFailed = useCallback(
    (sourceRejected: boolean) => {
      if (packed && !readMedia && sourceRejected) {
        setReady(false);
        setReadMedia(true);
      } else setFailed(true);
    },
    [packed, readMedia],
  );

  useEffect(() => {
    if (!readMedia) return;
    const controller = new AbortController();
    const limit = setTimeout(() => controller.abort(), 30_000);
    let active = true;
    let url: string | undefined;
    void readPackedHero(controller.signal)
      .then((media) => {
        if (!active) return;
        url = URL.createObjectURL(media);
        setLocalMedia(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => clearTimeout(limit));
    return () => {
      active = false;
      controller.abort();
      clearTimeout(limit);
      if (url) URL.revokeObjectURL(url);
    };
  }, [readMedia]);

  useEffect(() => {
    if (!packed || !source || !video.current || !canvas.current) return;
    const stop = renderPackedHero(
      video.current,
      canvas.current,
      () => setReady(true),
      () => setFailed(true),
    );
    if (!stop) setFailed(true);
    return stop;
  }, [packed, source]);

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    if (!shouldPlay || !source) {
      player.pause();
      return;
    }
    let current = true;
    let nearingEnd = false;
    function play() {
      void player?.play().catch((error: unknown) => {
        if (current && (!(error instanceof DOMException) || error.name !== "AbortError"))
          mediaFailed(error instanceof DOMException && error.name === "NotSupportedError");
      });
    }
    function trackLoop() {
      if (!player) return;
      if (player.currentTime > player.duration - 0.6) nearingEnd = true;
      else if (player.currentTime > 0.25 && !player.paused) nearingEnd = false;
    }
    function resumeLoop() {
      // Some WebKit media backends seek to zero on loop and leave the decoder paused.
      if (!player || !nearingEnd || !player.paused || player.seeking || player.currentTime > 0.25)
        return;
      nearingEnd = false;
      play();
    }
    if (packed) {
      player.addEventListener("timeupdate", trackLoop);
      player.addEventListener("seeked", resumeLoop);
    }
    play();
    return () => {
      current = false;
      player.removeEventListener("timeupdate", trackLoop);
      player.removeEventListener("seeked", resumeLoop);
      player.pause();
    };
  }, [mediaFailed, packed, shouldPlay, source]);

  if (failed) return null;

  const player = (
    <video
      ref={video}
      className={
        packed ? "focused-scene__video focused-scene__video--decoder" : "focused-scene__video"
      }
      data-ready={!packed && ready && !staticForMotion}
      src={source}
      tabIndex={-1}
      aria-hidden="true"
      preload={requested && visible ? "auto" : "none"}
      autoPlay={shouldPlay}
      loop
      muted
      playsInline
      onPlaying={packed ? undefined : () => setReady(true)}
      onError={source ? (event) => mediaFailed(event.currentTarget.error?.code === 4) : undefined}
    />
  );
  return (
    <>
      {packed ? <div className="focused-scene__decoder-slot">{player}</div> : player}
      {packed && (
        <canvas
          ref={canvas}
          className="focused-scene__video"
          data-ready={ready && !staticForMotion}
          width={1176}
          height={784}
          tabIndex={-1}
          aria-hidden="true"
        />
      )}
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
