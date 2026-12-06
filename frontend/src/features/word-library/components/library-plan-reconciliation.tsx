import type { PrivatePlan, WordEntry } from "@yds-atlas/shared";
import { CalendarDays, Cloud, HardDrive, Info } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/dialog";
import type { useAccountPlan } from "../hooks/use-account-plan";

type AccountPlan = ReturnType<typeof useAccountPlan>;
export function PendingPlanCommand({
  cloud,
  onConfirmed,
  onAbandoned,
}: {
  cloud: AccountPlan;
  onConfirmed: () => void;
  onAbandoned: () => void;
}) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState(false);
  return (
    <section
      aria-label={t("accountData.pendingRegion")}
      className="mx-auto max-w-lg space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-7"
    >
      <Info aria-hidden="true" className="size-5 text-atlas-blue" />
      <h1 className="text-xl font-semibold">{t("accountData.pendingTitle")}</h1>
      <p role="status" className="text-sm leading-relaxed text-muted-foreground">
        {cloud.choiceError || cloud.error || t("accountData.unconfirmed")}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          disabled={cloud.busy}
          onClick={() =>
            void cloud.replay().then((confirmed) => {
              if (confirmed) onConfirmed();
            })
          }
        >
          {t("accountData.replay")}
        </Button>
        <Dialog open={confirm} onOpenChange={setConfirm}>
          <DialogTrigger asChild>
            <Button disabled={cloud.busy} variant="outline">
              {t("accountData.current")}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader className="block pr-14">
              <DialogTitle>{t("accountData.current")}</DialogTitle>
              <DialogDescription>{t("accountData.abandon")}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap justify-end gap-2 p-5">
              <Button variant="ghost" onClick={() => setConfirm(false)}>
                {t("common.close")}
              </Button>
              <Button
                onClick={() => {
                  setConfirm(false);
                  onAbandoned();
                  void cloud.abandon();
                }}
              >
                {t("accountData.current")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </section>
  );
}
export function LibraryPlanReconciliation({
  cloud,
  words,
  requested,
  onDismiss,
}: {
  cloud: AccountPlan;
  words: WordEntry[];
  requested: boolean;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const active = open || requested;
  const labels = new Map(words.map((word) => [word.id, word.word]));
  const title = cloud.legacy ? t("accountData.reviewTitle") : t("accountData.start");
  function changeOpen(next: boolean) {
    if (cloud.busy) return;
    setOpen(next);
    if (!next) onDismiss();
  }
  return (
    <Dialog open={active} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="w-fit">
          <CalendarDays aria-hidden="true" size={16} /> {title}
        </Button>
      </DialogTrigger>
      {active && (
        <PlanReconciliationContent
          cloud={cloud}
          labels={labels}
          title={title}
          close={() => {
            setOpen(false);
            onDismiss();
          }}
        />
      )}
    </Dialog>
  );
}

function PlanReconciliationContent({
  cloud,
  labels,
  title,
  close,
}: {
  cloud: AccountPlan;
  labels: Map<string, string>;
  title: string;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [replace, setReplace] = useState(false);
  const [revision] = useState(cloud.choiceRevision);
  const [source] = useState<PrivatePlan | null>(cloud.legacy);
  async function save() {
    if (await cloud.chooseLocal(revision, source)) close();
  }

  return (
    <DialogContent>
      <DialogHeader className="block pr-14">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {t(
            cloud.legacy
              ? cloud.server
                ? "accountData.reviewHint"
                : "accountData.reviewWithoutAccountPlan"
              : "accountData.startHint",
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 p-5">
        {cloud.legacy && (
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["accountData.local", cloud.legacy, HardDrive],
                ["accountData.remote", cloud.server, Cloud],
              ] as const
            ).map(([label, doc, Icon]) => (
              <div
                key={label}
                className="min-w-0 space-y-2 rounded-xl border border-border bg-muted/30 p-3"
              >
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <Icon size={16} /> {t(label)}
                </h3>
                {doc ? (
                  <>
                    <p className="text-sm">{t("accountData.size", { size: doc.size })}</p>
                    <details className="text-sm text-muted-foreground">
                      <summary className="cursor-pointer">
                        {t("accountData.planDetails", { count: doc.groups.length })}
                      </summary>
                      <ul className="mt-2 max-h-40 space-y-2 overflow-auto break-words">
                        {doc.groups.map((group) => (
                          <li key={group.day}>
                            {t("accountData.day", { day: group.day })} ·{" "}
                            {group.words
                              .map((id) => labels.get(id) ?? t("accountData.unlistedWord"))
                              .join(", ")}
                          </li>
                        ))}
                      </ul>
                      <p className="mt-2">
                        {t("accountData.excluded")} · {doc.exclusions.length}
                      </p>
                    </details>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("accountData.noPlan")}</p>
                )}
              </div>
            ))}
          </div>
        )}
        {cloud.orphanIds.length > 0 && (
          <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
            {t("accountData.orphans", { count: cloud.orphanIds.length })}
          </p>
        )}
        {replace && (
          <p className="rounded-lg border border-border p-3 text-sm">{t("accountData.replace")}</p>
        )}
        {cloud.choiceError && (
          <p role="alert" className="text-sm text-destructive">
            {cloud.choiceError}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {cloud.server && !replace && (
            <Button
              onClick={() =>
                void cloud.chooseServer().then((ok) => {
                  if (ok) close();
                })
              }
              disabled={cloud.busy}
            >
              {t("accountData.keep")}
            </Button>
          )}
          {replace && (
            <Button variant="ghost" onClick={() => setReplace(false)} disabled={cloud.busy}>
              {t("common.cancel")}
            </Button>
          )}
          <Button
            variant={cloud.server ? (replace ? "destructive" : "outline") : "default"}
            disabled={cloud.busy}
            onClick={() => {
              if (cloud.server && !replace) setReplace(true);
              else void save();
            }}
          >
            {t(
              replace
                ? "accountData.replaceAction"
                : cloud.legacy
                  ? "accountData.upload"
                  : "accountData.start",
            )}
          </Button>
        </div>
      </div>
    </DialogContent>
  );
}
