import { ArrowUp, LoaderCircle } from "lucide-react";
import type { FormEvent, KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import { Textarea } from "@/shared/ui/textarea";

export function ChatComposer({
  draft,
  setDraft,
  disabled,
  busy,
  error,
  onSubmit,
}: {
  draft: string;
  setDraft: (draft: string) => void;
  disabled: boolean;
  busy: boolean;
  error: boolean;
  onSubmit: () => void;
}) {
  const { t } = useTranslation();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!disabled && !busy && draft.trim()) onSubmit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!disabled && !busy && draft.trim()) onSubmit();
    }
  }

  return (
    <form
      onSubmit={submit}
      className="atlas-chat-composer shrink-0 p-2.5"
      aria-busy={busy}
      data-error={error}
    >
      <div className="flex items-end gap-2">
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          aria-label={t("chat.placeholder")}
          placeholder={t("chat.placeholder")}
          className="atlas-chat-input max-h-24 min-h-10 resize-none border-0 bg-transparent px-2 py-2 text-sm shadow-none"
          maxLength={1800}
          rows={1}
          readOnly={busy}
          aria-disabled={busy || undefined}
          disabled={disabled}
        />
        <Button
          type="submit"
          size="icon"
          className="atlas-chat-send size-11 shrink-0 rounded-xl"
          aria-label={t("chat.send")}
          disabled={!draft.trim() || disabled || busy}
        >
          {busy ? (
            <LoaderCircle size={18} className="motion-safe:animate-spin" aria-hidden="true" />
          ) : (
            <ArrowUp size={18} aria-hidden="true" />
          )}
        </Button>
      </div>
    </form>
  );
}
