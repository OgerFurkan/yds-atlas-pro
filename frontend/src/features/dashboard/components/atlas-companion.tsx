import { useAnimate, useInView } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePrefersReducedMotion } from "@/shared/hooks/use-prefers-reduced-motion";
import { LocalHeroVideo } from "./local-hero-video";

export function AtlasCompanion({
  celebrate,
  onCelebrated,
  bootstrapping,
}: {
  celebrate?: boolean;
  onCelebrated?: () => void;
  bootstrapping?: boolean;
}) {
  const { t } = useTranslation();
  const scene = useRef<HTMLElement>(null);
  const inView = useInView(scene);
  const reduced = usePrefersReducedMotion();
  const [desktop, setDesktop] = useState(false);
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const [mascot, animateMascot] = useAnimate<HTMLDivElement>();

  useEffect(() => {
    const viewport = window.matchMedia("(min-width: 1024px) and (pointer: fine)");
    const update = () => setDesktop(viewport.matches);
    const visibility = () => setVisible(document.visibilityState === "visible");
    update();
    viewport.addEventListener("change", update);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      viewport.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  const localPlayback =
    import.meta.env.MODE === "manual-review" &&
    [
      "http://127.0.0.1:56241",
      "http://127.0.0.1:56251",
      "http://127.0.0.1:56261",
      "http://127.0.0.1:56271",
      "http://127.0.0.1:56281",
    ].includes(location.origin);
  const animate = desktop && visible && inView && !reduced;
  useEffect(() => {
    if (!animate || !celebrate || !mascot.current) return;
    const node = mascot.current;
    let current = true;
    const reaction = animateMascot(
      node,
      { y: [0, -7, 0], scale: [1, 1.012, 1] },
      { duration: 0.52 },
    );
    void reaction.then(() => {
      if (current) onCelebrated?.();
    });
    return () => {
      current = false;
      reaction.stop();
      node.style.transform = "";
    };
  }, [animate, animateMascot, celebrate, mascot, onCelebrated]);

  return (
    <figure ref={scene} className="focused-scene" aria-label={t("companion.aria")}>
      <div
        ref={mascot}
        className="focused-scene__mascot"
        data-mascot-motion={animate && !localPlayback ? "active" : "static"}
      >
        <picture>
          <source srcSet="/brand/atlas-hero-study.webp" type="image/webp" />
          <img
            src="/brand/atlas-hero-study.png"
            alt=""
            width={1536}
            height={1024}
            fetchPriority="high"
          />
        </picture>
        {localPlayback && !bootstrapping && (
          <LocalHeroVideo visible={visible && inView} reduced={reduced} />
        )}
      </div>
    </figure>
  );
}
