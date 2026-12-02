import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { withLocalWordWrite } from "@/features/word-library/api/local-word-repository";
import { supabase } from "@/shared/api/supabase-client";
import { readStoredText } from "@/shared/lib/storage";
import { storageKeys } from "@/shared/lib/storage-keys";
import { setStorageScope } from "@/shared/lib/storage-scope";
import { Button } from "@/shared/ui/button";
import { createAccountApi } from "../api/account-api";
import {
  type AccountBootstrap,
  AccountDraftConflict,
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
  ) => ReactNode;
}) {
  const { t, i18n } = useTranslation();
  setStorageScope(userId);
  const api = useMemo(() => (userId ? createAccountApi(userId) : null), [userId]);
  const [initial, setInitial] = useState<AccountBootstrap | null>(null);
  const [ready, setReady] = useState(!userId);
  const [conflict, setConflict] = useState<{ raw: string; revision: number } | null>(null);
  const [error, setError] = useState("");
  const [loadingRequested, setLoadingRequested] = useState(true);
  useEffect(() => {
    if (!api || !userId || !loadingRequested) return;
    let active = true;
    const load = async () => {
      const before = readStoredText(storageKeys.gameSession);
      const state = await api.load();
      return { before, state };
    };
    void load()
      .then(async ({ before, state }) => {
        if (!active) return;
        try {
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
        } catch (cause) {
          if (active && cause instanceof AccountDraftConflict && before && state.session)
            setConflict({ raw: before, revision: state.session.revision });
          throw cause;
        }
        if (!active) return;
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
          {error && conflict && userId && api && (
            <Button
              variant="outline"
              disabled={loadingRequested}
              onClick={async () => {
                if (!window.confirm(t("dashboard.draftConfirm"))) return;
                try {
                  const state = await api.load();
                  if (state.session?.revision !== conflict.revision)
                    throw new Error("Bulut sürümü değişti. Yeniden dene.");
                  await withLocalWordWrite(() => adoptRemoteSession(userId, conflict.raw, state));
                  setConflict(null);
                  setLoadingRequested(true);
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : "Taslak korundu.");
                }
              }}
            >
              {t("dashboard.draftAdopt")}
            </Button>
          )}
          {error && (
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                onClick={() => {
                  setConflict(null);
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
  return children(api, initial);
}
