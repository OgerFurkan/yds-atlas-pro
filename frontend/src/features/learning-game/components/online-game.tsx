import { type OnlineAction, type OnlineView, phaseLabels } from "@yds-atlas/shared";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/dialog";
import { PronunciationButtons } from "@/shared/ui/pronunciation-buttons";
import { WordCredit } from "@/shared/ui/word-credit";
export function OnlineGame({
  view,
  busy,
  act,
  leave,
}: {
  view: OnlineView;
  busy: boolean;
  act: (a: OnlineAction) => void;
  leave: () => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const active = view.status === "active";
  return (
    <section
      className="mx-auto max-w-3xl space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-7"
      aria-busy={busy}
      data-phase={view.phase}
      data-group={view.group}
    >
      <h1 className="font-display text-2xl font-semibold">
        {active
          ? phaseLabels[view.phase]
          : view.status === "complete"
            ? "Değerlendirme tamamlandı"
            : view.status === "expired"
              ? "Değerlendirme süresi doldu"
              : "Değerlendirme iptal edildi"}
      </h1>
      {active && (
        <>
          <p className="text-sm text-muted-foreground">
            Grup {view.group} · {view.total} kelime
          </p>
          {view.prompt && (
            <h2 className="break-words rounded-xl bg-muted/55 p-4 text-xl font-semibold" lang="en">
              {view.prompt}
            </h2>
          )}
          {view.phase === "flashcards" && !revealed && (
            <Button onClick={() => setRevealed(true)}>Kartı çevir ve anlamı göster</Button>
          )}
          {view.choices && (
            <div className="grid gap-2 sm:grid-cols-2">
              {view.choices.map((option) => (
                <Button
                  key={option.token}
                  data-side={option.side}
                  className="min-w-0 justify-start whitespace-normal break-words py-2 text-left"
                  variant={option.selected ? "default" : "outline"}
                  disabled={
                    busy ||
                    option.matched ||
                    (!option.side && view.feedback !== undefined) ||
                    (!!option.side && view.feedback === false)
                  }
                  onClick={() => act({ kind: "choose", token: option.token })}
                >
                  {option.text}
                </Button>
              ))}
            </div>
          )}
          {view.feedback !== undefined && (
            <p role="status" className="text-sm font-semibold">
              {view.feedback ? "Doğru" : "Yanlış"}
            </p>
          )}
          {view.lesson && (view.phase !== "flashcards" || revealed) && (
            <div className="space-y-2 rounded-xl border border-border p-4 text-sm leading-relaxed">
              <p>
                <strong lang="en">{view.lesson.word}</strong> · {view.lesson.meanings.join(", ")}
              </p>
              <p>{[view.lesson.partOfSpeech, view.lesson.cefr].filter(Boolean).join(" · ")}</p>
              {view.lesson.usageNote && <p>{view.lesson.usageNote}</p>}
              {view.lesson.sentence && <p lang="en">{view.lesson.sentence}</p>}
              {view.lesson.translation && <p>{view.lesson.translation}</p>}
              {view.lesson.examples?.length > 0 && (
                <details>
                  <summary className="cursor-pointer font-medium">
                    Örnek cümleler ({view.lesson.examples.length})
                  </summary>
                  <ol className="mt-2 list-decimal space-y-2 pl-5">
                    {view.lesson.examples.map(({ sentence, translation }) => (
                      <li key={sentence}>
                        <p lang="en">{sentence}</p>
                        <p>{translation}</p>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              <PronunciationButtons
                word={view.lesson.word}
                uk={view.lesson.pronunciationUk}
                us={view.lesson.pronunciationUs}
              />
              {view.lesson.attribution && <WordCredit credit={view.lesson.attribution} />}
            </div>
          )}
          {view.confidence && (
            <div className="grid gap-2 sm:grid-cols-3">
              {([-10, 0, 20] as const).map((value, i) => (
                <Button
                  key={value}
                  disabled={busy}
                  variant="outline"
                  className="whitespace-normal"
                  onClick={() => act({ kind: "confidence", value })}
                >
                  {["Zor hatırladım", "Hatırladım", "Kolay hatırladım"][i]}
                </Button>
              ))}
            </div>
          )}
          {view.next && (view.phase !== "flashcards" || revealed) && (
            <Button disabled={busy} onClick={() => act({ kind: "next" })}>
              {view.feedback === false && view.phase.endsWith("matching")
                ? "Yeniden dene"
                : "Devam et"}
            </Button>
          )}
          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <Button variant="outline" disabled={busy} onClick={leave}>
              Ara ver
            </Button>
            <Dialog open={confirm} onOpenChange={setConfirm}>
              <DialogTrigger asChild>
                <Button variant="ghost" disabled={busy}>
                  İptal et
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-md" role="alertdialog">
                <DialogHeader className="block">
                  <DialogTitle>Değerlendirme iptal edilsin mi?</DialogTitle>
                  <DialogDescription>
                    Bu görevin yanıtları puana dönüşmeyecek. Önceki puanların korunur.
                  </DialogDescription>
                </DialogHeader>
                <div className="flex flex-wrap justify-end gap-2 p-4">
                  <Button variant="outline" onClick={() => setConfirm(false)}>
                    Göreve dön
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={busy}
                    onClick={() => {
                      setConfirm(false);
                      act({ kind: "cancel" });
                    }}
                  >
                    Görevi iptal et
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </>
      )}
      {!active && (
        <>
          {view.results?.map((w) => (
            <p key={w.word} className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
              <strong>{w.word}</strong> · {w.meaning} ·{" "}
              {w.score === null
                ? "Kelime değişti veya silindi. Puan işlenmedi."
                : w.score >= 80
                  ? "Öğrenilen"
                  : w.score >= 40
                    ? "Tekrar gerektiren"
                    : "Zorlanılan"}
            </p>
          ))}
          <Button onClick={leave}>Ana sayfa</Button>
        </>
      )}
    </section>
  );
}
