import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { readSession } from "@/features/learning-game/task-storage";
import { withLocalWordWrite } from "@/features/word-library/api/local-word-repository";
import { supabase } from "@/shared/api/supabase-client";
import { readStoredText } from "@/shared/lib/storage";
import { storageKeys } from "@/shared/lib/storage-keys";
import { setStorageScope, storageGeneration } from "@/shared/lib/storage-scope";
import { Button } from "@/shared/ui/button";
import { createAccountApi } from "../api/account-api";
import {
  type AccountBootstrap,
  adoptRemoteSession,
  bootstrapAccount,
} from "../model/account-cache";
export function AccountWorkspace({
  userId,
  children,
  loadingFallback,
}: {
  loadingFallback?: ReactNode;
  userId: string | null;
  children: (
    api: ReturnType<typeof createAccountApi> | null,
    initial: AccountBootstrap | null,
    draftNotice: ReactNode,
  ) => ReactNode;
}) {
  const { t, i18n } = useTranslation();
  setStorageScope(userId);
  const api = useMemo(() => (userId ? createAccountApi(userId) : null), [userId]);
  const [initial, setInitial] = useState<AccountBootstrap | null>(null);
  const [ready, setReady] = useState(!userId);
  const [workspaceVersion, setWorkspaceVersion] = useState(0);
  const [resolving, setResolving] = useState(false);
  const [draftError, setDraftError] = useState(false);
  const [error, setError] = useState("");
  const [loadingRequested, setLoadingRequested] = useState(true);
  useEffect(() => {
    if (!api || !userId || !loadingRequested) return;
    let active = true;
    const load = async () => {
      const before = readStoredText(storageKeys.gameSession);
      const draft = z.uuid().safeParse(readSession()?.id);
      const state = await api.load(draft.data);
      return { before, state };
    };
    void load()
      .then(async ({ before, state }) => {
        if (!active) return;
        const initial = await withLocalWordWrite(() => {
          if (active)
            return bootstrapAccount(
              state,
              before === readStoredText(storageKeys.gameSession),
              userId,
            );
        });
        if (!active || !initial) return;
        setInitial(initial);
        setWorkspaceVersion((version) => version + 1);
        setDraftError(false);
        setReady(true);
        setError("");
      })
      .catch((error) => {
        if (active) setError(error instanceof Error ? error.message : "Hesap yüklenemedi.");
      })
      .finally(() => {
        if (active) setLoadingRequested(false);
      });
    return () => {
      active = false;
    };
  }, [api, loadingRequested, userId]);
  if (!ready && !error && loadingFallback) return loadingFallback;
  if (!ready)
    return (
      <main className="grid min-h-dvh place-items-center bg-atlas-canvas px-4 py-8 text-center">
        <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-card p-5 sm:p-8">
          <img src="/brand/atlas-library-total.webp" alt="" className="size-24 object-contain" />
          {!error && (
            <LoaderCircle
              aria-hidden="true"
              className="size-8 animate-spin text-atlas-orange motion-reduce:animate-none"
            />
          )}
          <h1 className="text-xl font-bold text-atlas-navy">
            {t(error ? "dashboard.accountError" : "dashboard.accountLoading")}
          </h1>
          <p
            role={error ? "alert" : "status"}
            className="text-sm leading-relaxed text-muted-foreground"
          >
            {error
              ? i18n.resolvedLanguage === "en"
                ? t("dashboard.accountErrorDescription")
                : error
              : t("dashboard.accountLoadingDescription")}
          </p>
          {error && (
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                onClick={() => {
                  setError("");
                  setLoadingRequested(true);
                }}
              >
                {t("dashboard.retry")}
              </Button>
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    const result = await supabase?.auth.signOut({ scope: "local" });
                    if (result?.error) setError("Çıkış yapılamadı.");
                  } catch {
                    setError("Çıkış yapılamadı.");
                  }
                }}
              >
                {t("dashboard.accountSignOut")}
              </Button>
            </div>
          )}
        </div>
      </main>
    );
  const conflict = initial?.sessionConflict;
  async function resolveDraft() {
    if (!api || !userId || !conflict || !window.confirm(t("dashboard.draftConfirm"))) return;
    const generation = storageGeneration();
    setResolving(true);
    try {
      const state = await api.load();
      if (
        state.session?.snapshot.id !== conflict.id ||
        state.session.revision !== conflict.revision
      )
        throw new Error("Cloud session changed.");
      await withLocalWordWrite(() => {
        if (storageGeneration() !== generation) throw new Error("Account changed.");
        adoptRemoteSession(userId, conflict.raw, state);
      });
      setInitial(state);
      setDraftError(false);
      setWorkspaceVersion((version) => version + 1);
    } catch {
      setDraftError(true);
    } finally {
      setResolving(false);
    }
  }
  const draftNotice = conflict && (
    <section className="mb-4 space-y-2 rounded-xl border border-border bg-card p-4">
      <p role="status" className="text-sm font-semibold">
        {t("dashboard.draftConflict")}
      </p>
      <p className="text-sm text-muted-foreground">{t("dashboard.draftConflictDescription")}</p>
      {(draftError || error) && (
        <p role="alert" className="text-sm text-muted-foreground">
          {t("dashboard.draftResolveError")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={resolving || loadingRequested || draftError || !!error}
          onClick={() => void resolveDraft()}
        >
          {t("dashboard.draftAdopt")}
        </Button>
        {(draftError || error) && (
          <Button
            size="sm"
            variant="ghost"
            disabled={loadingRequested}
            onClick={() => setLoadingRequested(true)}
          >
            {t("dashboard.retry")}
          </Button>
        )}
      </div>
    </section>
  );
  return <Fragment key={workspaceVersion}>{children(api, initial, draftNotice)}</Fragment>;
}
