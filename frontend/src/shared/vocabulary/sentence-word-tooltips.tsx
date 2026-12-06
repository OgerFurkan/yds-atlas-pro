import {
  headwordForms,
  headwordMatcher,
  type LexiconPreview,
  lemmaCandidates,
} from "@yds-atlas/shared";
import { getStarterWord } from "@yds-atlas/shared/starter-vocabulary";
import {
  type FocusEvent,
  type ReactNode,
  type Ref,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { LessonContextLookup } from "./open-turkish-dictionary";
import {
  nearbyPhrases,
  normalizeTooltipWord,
  type SentencePiece,
  splitSentenceWords,
  type TooltipVocabulary,
} from "./sentence-tooltip";
import { SentenceTooltipCard } from "./sentence-tooltip-card";
import { VocabularyContext } from "./sentence-vocabulary-context";
import { useOpenSentenceLookup, useSentenceLookup } from "./use-sentence-lookup";
import { ViewportTooltip } from "./viewport-tooltip";

type Props = {
  text: string;
  focusWord?: TooltipVocabulary | null;
  allowDuringGame?: boolean;
  preferPersonal?: boolean;
  contextOnly?: boolean;
  lessonLookup?: LessonContextLookup;
  renderAction?: (
    entry: Pick<LexiconPreview, "word" | "meanings" | "partOfSpeech" | "attribution">,
  ) => ReactNode;
  highlight?: { start: number; end: number; className: string; ref: Ref<HTMLElement> };
};
export function SentenceWordTooltips(props: Props) {
  const ctx = useContext(VocabularyContext);
  return (
    <SentenceTokens
      key={JSON.stringify([
        ctx.owner,
        ctx.lookup,
        props.contextOnly,
        Boolean(props.lessonLookup),
        props.text,
      ])}
      {...props}
    />
  );
}
function SentenceTokens({
  text,
  focusWord,
  allowDuringGame = false,
  preferPersonal = false,
  contextOnly = false,
  lessonLookup,
  renderAction,
  highlight,
}: Props) {
  const ctx = useContext(VocabularyContext),
    id = useId();
  const parts = useMemo(() => splitSentenceWords(text), [text]);
  const target = useMemo(() => {
    if (!focusWord) return undefined;
    return { forms: headwordForms(focusWord), match: headwordMatcher(focusWord)(text) };
  }, [focusWord, text]);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [key, setKey] = useState("");
  const [offset, setOffset] = useState(-1);
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const [pinned, setPinned] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const prefix = `${id}-`;
  const { select } = ctx;
  const interactive = ctx.enabled || allowDuringGame;
  // Signed-in cloze help must pass the existing exact-word server guard.
  const guarded = !!lessonLookup || (contextOnly && !!ctx.owner);
  const poolLookup = interactive && !guarded && ctx.lookup;
  const lookup = poolLookup || (interactive && guarded);
  const open = interactive && !!ctx.active?.startsWith(prefix);
  const { rows, status, setAttempt, request, fetchedAt } = useSentenceLookup(
    parts,
    ctx.owner,
    poolLookup,
    open,
  );
  function close(focus = false) {
    clearTimeout(timer.current);
    if (focus) anchor?.focus({ preventScroll: true });
    ctx.select(null);
    setPinned(null);
  }
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (
        e.target instanceof Node &&
        !anchor?.contains(e.target) &&
        !document.getElementById(id)?.contains(e.target)
      ) {
        select(null);
        setPinned(null);
      }
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, anchor, select, id]);
  const candidates = lemmaCandidates(key);
  const exact = rows.filter((r) => r.word === key);
  const matches = exact.length ? exact : rows.filter((r) => candidates.includes(r.word));
  const selected = matches.length === 1 ? matches[0] : undefined;
  const showPersonal = !contextOnly && (preferPersonal || allowDuringGame);
  const personalFocus = showPersonal && focusWord?.meanings.length && isTarget(key, offset);
  const terms = (guarded ? [key] : [...nearbyPhrases(parts, offset), key]).filter(
    (word) => word.length <= 45 && /^[a-z]+(?:[' -][a-z]+)*$/.test(word),
  );
  const preferred = terms.find((term) => term === "pen pal" || term === "pen pals");
  const known =
    interactive && !guarded && !personalFocus
      ? terms.map(getStarterWord).find((word) => word)
      : undefined;
  const remote = useOpenSentenceLookup(
    open &&
      lookup &&
      !personalFocus &&
      (guarded ||
        (status === "ready" && !matches.length && !known) ||
        status === "unavailable" ||
        status === "error" ||
        (status === "ready" && preferred))
      ? preferred
        ? [preferred, ...terms.filter((term) => term !== preferred)]
        : terms
      : [],
    ctx.owner,
    lookupAttempt,
    lessonLookup,
  );
  function isTarget(token: string, position: number) {
    const span = target?.match;
    return Boolean(
      target?.forms.has(token) ||
        (span && position >= span.index && position < span.index + span.text.length) ||
        (focusWord &&
          (lemmaCandidates(token).includes(normalizeTooltipWord(focusWord.word)) ||
            focusWord.alternatives?.some((term) => normalizeTooltipWord(term) === token))),
    );
  }
  function renderPiece(part: SentencePiece) {
    if (part.kind !== "word") return <span key={part.offset}>{part.text}</span>;
    const token = normalizeTooltipWord(part.text),
      active = ctx.active === prefix + part.offset;
    const focus = isTarget(token, part.offset);
    function activate(el: HTMLElement) {
      if (status === "ready" && Date.now() - fetchedAt.current > 60_000) {
        fetchedAt.current = Date.now();
        setAttempt((v) => v + 1);
      }
      clearTimeout(timer.current);
      setAnchor(el);
      setKey(token);
      setOffset(part.offset);
      ctx.select(prefix + part.offset);
      if (guarded) setLookupAttempt((value) => value + 1);
      else if (!showPersonal || !focus || !focusWord?.meanings.length) request(true);
    }
    const clearCloseTimer = () => clearTimeout(timer.current);
    const scheduleClose = (event: PointerEvent) => {
      if (pinned === part.offset || event.pointerType !== "mouse") return;
      const target = event.relatedTarget;
      if (
        target instanceof Node &&
        (anchor?.contains(target) || document.getElementById(id)?.contains(target))
      )
        return;
      clearCloseTimer();
      timer.current = setTimeout(
        () => ctx.select((current) => (current === prefix + part.offset ? null : current)),
        220,
      );
    };
    function closeOnBlur(event: FocusEvent<HTMLElement>) {
      if (
        event.relatedTarget instanceof Node &&
        (anchor?.contains(event.relatedTarget) ||
          document.getElementById(id)?.contains(event.relatedTarget))
      )
        return;
      if (active) close();
    }
    if (!interactive || (lessonLookup && !/^[a-z]+(?:[-'][a-z]+)*$/.test(token)))
      return (
        <span key={part.offset} data-headword={focus} className="atlas-sentence-word">
          {part.text}
        </span>
      );
    return (
      <span
        key={part.offset}
        ref={(element) => {
          if (!element) return;
          const listeners = new AbortController();
          const options = { signal: listeners.signal };
          element.addEventListener("pointerenter", clearCloseTimer, options);
          element.addEventListener("pointerleave", scheduleClose, options);
          element.addEventListener(
            "keydown",
            (event) => {
              if (event.key === "Escape" && active) {
                event.preventDefault();
                event.stopPropagation();
                close(true);
              }
            },
            options,
          );
          return () => listeners.abort();
        }}
      >
        <button
          type="button"
          data-testid="sentence-word"
          data-word={token}
          data-headword={focus}
          data-inspected={active}
          className="atlas-sentence-word"
          aria-haspopup="dialog"
          aria-expanded={active}
          aria-controls={active ? id : undefined}
          onPointerEnter={(e) => {
            if (
              !active &&
              e.pointerType === "mouse" &&
              window.matchMedia("(any-hover: hover)").matches
            ) {
              setPinned(null);
              activate(e.currentTarget);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && active) {
              e.preventDefault();
              document
                .getElementById(id)
                ?.querySelector<HTMLButtonElement>("button")
                ?.focus({ preventScroll: true });
            }
          }}
          onFocus={(e) => activate(e.currentTarget)}
          onBlur={closeOnBlur}
          onClick={(e) => {
            if (active && pinned === part.offset) close();
            else {
              activate(e.currentTarget);
              setPinned(part.offset);
            }
          }}
        >
          {part.text}
        </button>
        {active && (
          <ViewportTooltip
            id={id}
            anchor={anchor}
            onEscape={() => close(true)}
            onBlur={closeOnBlur}
            onPointerEnter={clearCloseTimer}
            onPointerLeave={scheduleClose}
          >
            <SentenceTooltipCard
              text={part.text}
              token={token}
              personal={showPersonal && focus ? (focusWord ?? undefined) : undefined}
              selected={selected}
              fallback={remote?.result}
              known={known}
              renderDefinitionAction={lookup ? renderAction : undefined}
              action={selected && renderAction?.(selected)}
              matches={matches}
              lookup={lookup}
              owner={ctx.owner}
              status={remote?.status ?? status}
              onClose={() => close(true)}
              onRetry={() => {
                setAttempt((v) => v + 1);
                setLookupAttempt((v) => v + 1);
              }}
            />
          </ViewportTooltip>
        )}
      </span>
    );
  }

  const tokens = parts.map(renderPiece);
  let sentence: ReactNode = tokens;
  if (highlight) {
    const first = parts.findIndex((part) => part.offset === highlight.start);
    const next = parts.findIndex((part) => part.offset >= highlight.end);
    const end = next < 0 ? parts.length : next;
    if (first >= 0 && first < end)
      sentence = (
        <>
          {tokens.slice(0, first)}
          <mark ref={highlight.ref} className={highlight.className} tabIndex={-1}>
            {tokens.slice(first, end)}
          </mark>
          {tokens.slice(end)}
        </>
      );
  }
  return (
    <span data-testid="english-sentence-tooltips" lang="en">
      {sentence}
    </span>
  );
}
