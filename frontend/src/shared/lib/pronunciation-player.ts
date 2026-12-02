export type Accent = "UK" | "US";
export type PlaybackResult = "ended" | "stopped" | "error";
type PronunciationError = "unsupported" | "noVoice" | "blocked" | "failed";
export type PlaybackState =
  | { status: "idle" }
  | { status: "loading" | "playing" | "ended" | "canceled"; accent: Accent }
  | { status: "error"; accent: Accent; reason: PronunciationError };
type Platform = Pick<typeof window, "speechSynthesis" | "SpeechSynthesisUtterance" | "Audio">;
type Request = {
  accent: Accent;
  resolve: (result: PlaybackResult) => void;
  deadline?: ReturnType<typeof setTimeout>;
  leaveVoiceList?: () => void;
  dispose?: (interrupt: boolean) => void;
  started: boolean;
};

export const voiceWaitMs = 2500;
const startWaitMs = 6000;
const playbackLimitMs = 30_000;
let owner: (() => void) | undefined;
const warmed = new WeakSet<SpeechSynthesis>();

export function preparePronunciation(synthesis: SpeechSynthesis | undefined) {
  if (!synthesis || warmed.has(synthesis)) return;
  try {
    synthesis.getVoices();
    warmed.add(synthesis);
  } catch {
    // Playback can still report a device error on an explicit request.
  }
}

export function createPronunciationPlayer(
  platform: Platform,
  publish: (state: PlaybackState) => void,
) {
  let current: Request | undefined;

  function finish(
    request: Request,
    result: PlaybackResult,
    reason: PronunciationError = "failed",
    notify = true,
  ) {
    if (current !== request) return;
    current = undefined;
    if (owner === stop) owner = undefined;
    clearTimeout(request.deadline);
    try {
      request.leaveVoiceList?.();
      request.dispose?.(result !== "ended");
    } catch {
      // The request is already detached and still needs to settle.
    }
    const { accent } = request;
    if (notify) {
      if (result === "error") publish({ status: "error", accent, reason });
      else publish({ status: result === "ended" ? "ended" : "canceled", accent });
    }
    request.resolve(result);
  }

  function stop() {
    if (current) finish(current, "stopped");
  }

  function begin(request: Request) {
    request.deadline = setTimeout(() => finish(request, "error"), startWaitMs);
  }

  function start(request: Request) {
    if (current !== request || request.started) return;
    request.started = true;
    clearTimeout(request.deadline);
    request.deadline = setTimeout(() => finish(request, "error"), playbackLimitMs);
    publish({ status: "playing", accent: request.accent });
  }

  function end(request: Request) {
    finish(request, request.started ? "ended" : "error");
  }

  function playAudio(request: Request, url: string) {
    const audio = new platform.Audio(url);
    audio.onplaying = () => start(request);
    audio.onended = () => end(request);
    audio.onabort = () => finish(request, "stopped");
    audio.onerror = () => finish(request, "error");
    request.dispose = (interrupt) => {
      audio.onplaying = audio.onended = audio.onabort = audio.onerror = null;
      if (interrupt) audio.pause();
    };
    begin(request);
    void audio.play().catch((error: unknown) => {
      finish(
        request,
        "error",
        error instanceof DOMException && error.name === "NotAllowedError" ? "blocked" : "failed",
      );
    });
  }

  function playSpeech(request: Request, text: string) {
    const synth = platform.speechSynthesis;
    const Utterance = platform.SpeechSynthesisUtterance;
    if (!synth || !Utterance) {
      finish(request, "error", "unsupported");
      return;
    }

    const language = request.accent === "UK" ? "en-GB" : "en-US";
    function startWhenReady() {
      if (current !== request || request.dispose) return;
      try {
        const voices = synth
          .getVoices()
          .filter(
            (voice) => voice.lang.replaceAll("_", "-").toLowerCase() === language.toLowerCase(),
          );
        const voice = voices.find((item) => item.localService) ?? voices[0];
        if (!voice) return;
        request.leaveVoiceList?.();
        clearTimeout(request.deadline);
        const utterance = new Utterance(text);
        utterance.lang = language;
        utterance.rate = 0.85;
        utterance.voice = voice;
        utterance.onstart = () => start(request);
        utterance.onend = () => end(request);
        utterance.onerror = ({ error }) => {
          if (error === "interrupted" || error === "canceled") finish(request, "stopped");
          else finish(request, "error", error === "not-allowed" ? "blocked" : "failed");
        };
        request.dispose = (interrupt) => {
          utterance.onstart = utterance.onend = utterance.onerror = null;
          if (interrupt) synth.cancel();
        };
        begin(request);
        synth.speak(utterance);
      } catch {
        finish(request, "error");
      }
    }

    // Preserve the click's activation whenever an exact voice is already available.
    startWhenReady();
    if (current !== request || request.dispose) return;
    synth.addEventListener("voiceschanged", startWhenReady);
    request.leaveVoiceList = () => {
      synth.removeEventListener("voiceschanged", startWhenReady);
      request.leaveVoiceList = undefined;
    };
    request.deadline = setTimeout(() => finish(request, "error", "noVoice"), voiceWaitMs);
    startWhenReady();
  }

  return {
    play(text: string, accent: Accent, url?: string): Promise<PlaybackResult> {
      if (current?.accent === accent) {
        stop();
        return Promise.resolve("stopped");
      }
      owner?.();
      return new Promise((resolve) => {
        const request: Request = { accent, resolve, started: false };
        current = request;
        owner = stop;
        publish({ status: "loading", accent });
        try {
          if (url) playAudio(request, url);
          else playSpeech(request, text);
        } catch {
          finish(request, "error");
        }
      });
    },
    clear() {
      if (current) finish(current, "stopped", undefined, false);
    },
  };
}
