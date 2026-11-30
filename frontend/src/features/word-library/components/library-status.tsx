import { ArrowRight, CirclePlus, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";

export function LibraryStatus({
  loading,
  loadError,
  onReload,
  onRecoverEmpty,
}: {
  loading: boolean;
  loadError: string;
  onReload: () => void;
  onRecoverEmpty?: () => Promise<void>;
}) {
  const { t } = useTranslation();
  if (loading)
    return (
      <div
        role="status"
        className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground"
      >
        <span
          aria-hidden="true"
          className="size-5 animate-spin rounded-full border-2 border-border border-t-atlas-blue motion-reduce:animate-none"
        />
        {t("library.loading")}
      </div>
    );
  if (loadError)
    return (
      <div className="mx-auto flex min-h-56 max-w-xl flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card p-6 text-center">
        <div role="alert" className="space-y-1">
          <h1 className="text-xl font-semibold">{t("library.connectionError")}</h1>
          <p className="break-words text-sm text-muted-foreground">{loadError}</p>
        </div>
        <Button variant="link" type="button" onClick={onReload}>
          {t("library.retry")}
        </Button>
        {onRecoverEmpty && (
          <Button
            variant="secondary"
            type="button"
            onClick={() => {
              if (window.confirm(t("library.confirmRecoverEmpty"))) void onRecoverEmpty();
            }}
          >
            {t("library.recoverEmpty")}
          </Button>
        )}
      </div>
    );
  return null;
}

export function LibraryNoResults({ onReset }: { onReset: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-56 flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 text-center">
      <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
        <Search size={20} />
      </span>
      <strong className="text-sm text-foreground">{t("library.noMatch")}</strong>
      <span className="text-sm text-muted-foreground">{t("library.resetHint")}</span>
      <Button variant="link" type="button" onClick={onReset}>
        {t("library.clearFilters")}
      </Button>
    </div>
  );
}

export function LibraryEmpty({ onAdd, onBulk }: { onAdd: () => void; onBulk: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-border bg-card px-5 py-8 text-center">
      <div className="mb-4 grid size-16 place-items-center rounded-2xl bg-atlas-orange-pale">
        <img
          className="size-14 object-contain"
          src="/brand/atlas-mascot.png"
          alt={t("library.mascot")}
        />
      </div>
      <h2 className="mt-2 font-display text-2xl font-medium text-atlas-navy">
        {t("library.ready")}
      </h2>
      <p className="mt-1 max-w-[370px] text-sm leading-6 text-muted-foreground">
        {t("library.emptyHint")}
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
        <Button type="button" onClick={onAdd}>
          <CirclePlus size={16} /> {t("library.firstWord")}
        </Button>
        <Button variant="link" type="button" onClick={onBulk}>
          {t("library.upload")} <ArrowRight size={15} />
        </Button>
      </div>
    </div>
  );
}
