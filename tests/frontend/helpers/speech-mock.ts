import type { Page } from "../../../frontend/config/playwright/test-fixtures";

export async function installSpeechMock(page: Page, automatic = true) {
  await page.addInitScript(
    ({ automatic }) => {
      type MockUtterance = {
        onstart?: (() => void) | null;
        lang?: string;
        text: string;
        onend?: (() => void) | null;
        onerror?: ((event: { error: string }) => void) | null;
      };
      let current: MockUtterance | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let voices = ["en-GB", "en-US"];
      const events = new EventTarget();
      const controls = {
        calls: [] as { text: string; lang?: string }[],
        setVoices(next: string[]) {
          voices = next;
          events.dispatchEvent(new Event("voiceschanged"));
        },
        finish() {
          const playing = current;
          current = null;
          clearTimeout(timer);
          playing?.onend?.();
        },
        fail() {
          const playing = current;
          current = null;
          clearTimeout(timer);
          playing?.onerror?.({ error: "voice-unavailable" });
        },
      };
      Object.assign(window, { __speechMock: controls });
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        configurable: true,
        value: class {
          constructor(public text: string) {}
        },
      });
      Object.defineProperty(window, "speechSynthesis", {
        configurable: true,
        value: {
          getVoices: () => voices.map((lang) => ({ lang, localService: true })),
          addEventListener: events.addEventListener.bind(events),
          removeEventListener: events.removeEventListener.bind(events),
          cancel() {
            const playing = current;
            current = null;
            clearTimeout(timer);
            playing?.onerror?.({ error: "canceled" });
          },
          speak(utterance: MockUtterance) {
            current = utterance;
            controls.calls.push({ text: utterance.text, lang: utterance.lang });
            utterance.onstart?.();
            if (automatic) timer = setTimeout(controls.finish, 350);
          },
        },
      });
    },
    { automatic },
  );
}
