import { expect, test } from "bun:test";
import {
  createPronunciationPlayer,
  type PlaybackState,
  preparePronunciation,
  voiceWaitMs,
} from "../../../frontend/src/shared/lib/pronunciation-player";

class Utterance {
  lang = "";
  voice?: SpeechSynthesisVoice;
  onstart?: () => void;
  onend?: () => void;
  onerror?: (event: { error: string }) => void;

  constructor(readonly text: string) {}
}

class Media {
  static created: Media[] = [];
  static rejection: DOMException | null = null;
  onplaying?: () => void;
  onended?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  pauses = 0;

  constructor(readonly url: string) {
    Media.created.push(this);
  }

  play() {
    return Media.rejection ? Promise.reject(Media.rejection) : Promise.resolve();
  }

  pause() {
    this.pauses++;
  }
}

function fixture() {
  class Speech extends EventTarget {
    voices: SpeechSynthesisVoice[] = [];
    calls: Utterance[] = [];
    reads = 0;
    cancels = 0;

    getVoices() {
      this.reads++;
      return this.voices;
    }

    provide(...languages: string[]) {
      this.voices = languages.map((lang) => ({ lang, localService: true }) as SpeechSynthesisVoice);
      this.dispatchEvent(new Event("voiceschanged"));
    }

    speak(utterance: Utterance) {
      this.calls.push(utterance);
    }

    cancel() {
      this.cancels++;
    }
  }

  const speech = new Speech();
  const platform = {
    Audio: Media,
    SpeechSynthesisUtterance: Utterance,
    speechSynthesis: speech,
  } as unknown as Parameters<typeof createPronunciationPlayer>[0];
  function player() {
    const states: PlaybackState[] = [];
    return { states, ...createPronunciationPlayer(platform, (state) => states.push(state)) };
  }
  return { speech, platform, player };
}

test("warms up once and queues only the original click until an exact voice arrives", async () => {
  const { speech, platform, player } = fixture();
  preparePronunciation(platform.speechSynthesis);
  preparePronunciation(platform.speechSynthesis);
  expect(speech.reads).toBe(1);
  const voice = player();
  const result = voice.play("mitigate", "UK");
  expect(voice.states.at(-1)?.status).toBe("loading");
  speech.provide("tr-TR", "en-US");
  expect(speech.calls).toHaveLength(0);
  speech.provide("en_GB", "en-US");
  speech.provide("en-GB");
  expect(speech.calls).toHaveLength(1);
  const [utterance] = speech.calls;
  expect(utterance?.lang).toBe("en-GB");
  expect(utterance?.text).toBe("mitigate");
  expect(voice.states.at(-1)?.status).toBe("loading");
  utterance?.onstart?.();
  expect(voice.states.at(-1)).toEqual({ status: "playing", accent: "UK" });
  utterance?.onend?.();
  expect(await result).toBe("ended");
  expect(voice.states.map((state) => state.status)).toEqual(["loading", "playing", "ended"]);
});

test("cancel, owner switch and dispose prevent stale voice and playback callbacks", async () => {
  const { speech, player } = fixture();
  const first = player();
  const second = player();
  const pending = first.play("old", "UK");
  expect(await first.play("old", "UK")).toBe("stopped");
  expect(await pending).toBe("stopped");
  speech.provide("en-GB", "en-US");
  expect(speech.calls).toHaveLength(0);
  const a = first.play("previous", "UK");
  const staleStart = speech.calls[0]?.onstart;
  const staleEnd = speech.calls[0]?.onend;
  const b = second.play("next", "US");
  expect(await a).toBe("stopped");
  expect(speech.cancels).toBe(1);
  expect(speech.calls[1]?.lang).toBe("en-US");
  staleStart?.();
  staleEnd?.();
  expect(second.states.at(-1)?.status).toBe("loading");
  speech.calls[1]?.onstart?.();
  second.clear();
  expect(await b).toBe("stopped");
  expect(speech.cancels).toBe(2);
});

test("missing accents fail within the enumeration budget without a fallback", async () => {
  const { speech, player } = fixture();
  speech.provide("en-US", "en-AU");
  const voice = player();
  const started = performance.now();
  expect(await voice.play("only British", "UK")).toBe("error");
  expect(performance.now() - started).toBeLessThan(voiceWaitMs + 1000);
  expect(speech.calls).toHaveLength(0);
  expect(voice.states.at(-1)).toEqual({ status: "error", accent: "UK", reason: "noVoice" });
});

test("permission refusal, absent synthesis and synthetic end without start stay errors", async () => {
  const { speech, platform, player } = fixture();
  speech.provide("en-US");
  const voice = player();
  const blocked = voice.play("blocked", "US");
  speech.calls[0]?.onerror?.({ error: "not-allowed" });
  expect(await blocked).toBe("error");
  expect(voice.states.at(-1)).toEqual({ status: "error", accent: "US", reason: "blocked" });
  const bogusEnd = voice.play("no start", "US");
  speech.calls[1]?.onend?.();
  expect(await bogusEnd).toBe("error");
  const states: PlaybackState[] = [];
  const noSpeech = createPronunciationPlayer(
    { ...platform, SpeechSynthesisUtterance: undefined } as unknown as typeof platform,
    (state) => states.push(state),
  );
  expect(await noSpeech.play("unavailable", "UK")).toBe("error");
  expect(states.at(-1)).toEqual({ status: "error", accent: "UK", reason: "unsupported" });
});

test("URL audio needs a real playing signal and never falls through to synthesis", async () => {
  const { speech, player } = fixture();
  const voice = player();
  const good = voice.play("test", "UK", "/synthetic.wav");
  const media = Media.created.at(-1);
  expect(media?.url).toBe("/synthetic.wav");
  await Promise.resolve();
  expect(voice.states.at(-1)?.status).toBe("loading");
  media?.onplaying?.();
  expect(voice.states.at(-1)?.status).toBe("playing");
  media?.onended?.();
  expect(await good).toBe("ended");
  const bad = voice.play("test", "US", "/missing.wav");
  Media.created.at(-1)?.onerror?.();
  expect(await bad).toBe("error");
  expect(speech.calls).toHaveLength(0);
  Media.rejection = new DOMException("Autoplay unavailable", "NotAllowedError");
  try {
    expect(await voice.play("test", "US", "/blocked.wav")).toBe("error");
    expect(voice.states.at(-1)).toEqual({ status: "error", accent: "US", reason: "blocked" });
  } finally {
    Media.rejection = null;
  }
});
