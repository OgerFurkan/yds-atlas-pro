import {
  type LexiconPreview,
  type WordEntry,
  type WordInput,
  wordInputSchema,
  wordKey,
} from "@yds-atlas/shared";
import { BookmarkPlus, BookOpenText, Check, ClipboardList, LoaderCircle } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";

export { Listen } from "./discovery-listen";

export type DiscoveryLibrary = {
  owner: string | null;
  words: readonly WordEntry[];
  ready: boolean;
  saving?: boolean;
  save: (input: WordInput) => Promise<{ added: number; duplicates: number }>;
  onLogin: () => void;
};

export function DiscoveryCard({
  tone,
  heading,
  intro,
  children,
}: {
  tone: "exam" | "academic";
  heading: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const Icon = tone === "exam" ? ClipboardList : BookOpenText;
  return (
    <article className="atlas-discovery-card" data-tone={tone} aria-labelledby={id}>
      <header className="atlas-discovery-card__hero">
        <div className="atlas-discovery-card__headline">
          <h3 id={id} className="atlas-discovery-card__title">
            <Icon aria-hidden="true" size={19} strokeWidth={1.75} />
            <span>{heading}</span>
          </h3>
          {intro}
        </div>
        <DiscoveryArt tone={tone} />
      </header>
      {children}
    </article>
  );
}

function DiscoveryArt({ tone }: { tone: "exam" | "academic" }) {
  const file = tone === "exam" ? "atlas-daily-exam" : "atlas-academic-expression";
  return (
    <img
      className="atlas-discovery-card__art"
      src={`/brand/${file}.webp`}
      width={600}
      height={600}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}

export function discoveryInspectorAction(
  entry: Pick<LexiconPreview, "word" | "meanings" | "partOfSpeech" | "attribution">,
  library: DiscoveryLibrary,
) {
  const input = wordInputSchema.safeParse({
    word: entry.word,
    meanings: entry.meanings,
    partOfSpeech: entry.partOfSpeech,
    sourceUrl: entry.attribution?.source ?? "",
    attribution: entry.attribution ?? undefined,
  });
  return input.success && library.owner ? (
    <AddToLibrary input={input.data} library={library} />
  ) : null;
}

function GuestSaveLabel() {
  const { t } = useTranslation();
  return (
    <>
      <span className="atlas-discovery-card__wide-label">{t("discovery.signIn")}</span>
      <span className="atlas-discovery-card__compact-label" aria-hidden="true">
        {t("discovery.signInShort")}
      </span>
    </>
  );
}

export function SaveSpace({ library }: { library: DiscoveryLibrary }) {
  const { t } = useTranslation();
  const labels = library.owner
    ? (["save", "libraryLoading", "saving", "saved"] as const)
    : (["signIn"] as const);
  return (
    <div className="atlas-discovery-card__reserve atlas-discovery-card__stack" aria-hidden="true">
      {labels.map((label) => (
        <div className="atlas-discovery-card__actions" key={label}>
          <div className="atlas-discovery-card__save">
            <Button
              tabIndex={-1}
              disabled
              variant="outline"
              className="atlas-discovery-card__save-button"
            >
              <BookmarkPlus size={17} />
              {label === "signIn" ? <GuestSaveLabel /> : t(`discovery.${label}`)}
            </Button>
            <span className="atlas-discovery-card__save-message">
              {library.owner ? t("discovery.saveFailed") : null}
            </span>
          </div>
          <span className="atlas-discovery-card__audio-space" />
        </div>
      ))}
    </div>
  );
}

export function AddToLibrary({ input, library }: { input: WordInput; library: DiscoveryLibrary }) {
  const { t } = useTranslation();
  const busy = useRef(false);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const existing =
    !!library.owner && library.words.some((entry) => wordKey(entry.word) === wordKey(input.word));
  const saved = existing || state === "saved";
  async function add() {
    if (!library.owner) {
      library.onLogin();
      return;
    }
    if (!library.ready || library.saving || busy.current || saved) return;
    busy.current = true;
    setState("saving");
    try {
      const receipt = await library.save(input);
      if (
        (receipt.added === 1 && receipt.duplicates === 0) ||
        (receipt.added === 0 && receipt.duplicates === 1)
      )
        setState("saved");
      else setState("error");
    } catch {
      setState("error");
    } finally {
      busy.current = false;
    }
  }
  const label = saved
    ? "saved"
    : state === "saving"
      ? "saving"
      : !library.owner
        ? "signIn"
        : library.ready
          ? "save"
          : "libraryLoading";
  return (
    <div className="atlas-discovery-card__save">
      <Button
        type="button"
        variant="outline"
        className="atlas-discovery-card__save-button"
        aria-label={label === "signIn" ? t("discovery.signIn") : undefined}
        aria-busy={state === "saving"}
        disabled={
          saved || state === "saving" || !!library.saving || (!!library.owner && !library.ready)
        }
        onClick={() => void add()}
      >
        {saved ? (
          <Check className="atlas-discovery-card__saved-icon" size={17} aria-hidden="true" />
        ) : state === "saving" ? (
          <LoaderCircle className="motion-safe:animate-spin" size={17} aria-hidden="true" />
        ) : (
          <BookmarkPlus size={17} aria-hidden="true" />
        )}
        {label === "signIn" ? <GuestSaveLabel /> : t(`discovery.${label}`)}
      </Button>
      <span className="atlas-discovery-card__save-message" role="status">
        {state === "error" && !saved ? (
          t("discovery.saveFailed")
        ) : state === "saved" ? (
          <span className="sr-only">{t("discovery.saved")}</span>
        ) : null}
      </span>
    </div>
  );
}
