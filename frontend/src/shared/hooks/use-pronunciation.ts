import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  type Accent,
  createPronunciationPlayer,
  type PlaybackState,
  preparePronunciation,
} from "@/shared/lib/pronunciation-player";

export function usePronunciation(text: string, uk?: string, us?: string, scope?: Accent) {
  const source = useMemo(() => ({ text, uk, us, scope }), [text, uk, us, scope]);
  const [snapshot, setSnapshot] = useState<{ source: typeof source; state: PlaybackState }>();
  const state: PlaybackState = snapshot?.source === source ? snapshot.state : { status: "idle" };
  const player = useRef<ReturnType<typeof createPronunciationPlayer> | null>(null);

  useLayoutEffect(() => {
    preparePronunciation(window.speechSynthesis);
    const session = createPronunciationPlayer(window, (state) => setSnapshot({ source, state }));
    player.current = session;
    return () => {
      player.current = null;
      session.clear();
    };
  }, [source]);

  return {
    state,
    active: state.status === "playing" ? state.accent : null,
    pending: state.status === "loading" ? state.accent : null,
    play: (accent: Accent) =>
      player.current?.play(source.text, accent, accent === "UK" ? source.uk : source.us) ??
      Promise.resolve("stopped" as const),
  };
}
