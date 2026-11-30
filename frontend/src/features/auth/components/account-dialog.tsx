import type { User } from "@supabase/supabase-js";
import { Cloud, Download, HardDrive, LogOut, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { accountRequest } from "@/shared/api/api-client";
import { supabase } from "@/shared/api/supabase-client";
import { downloadJson } from "@/shared/lib/download-json";
import { readStoredText } from "@/shared/lib/storage";
import { storageKeys } from "@/shared/lib/storage-keys";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
export function AccountDialog({
  open,
  onOpenChange,
  user,
  onImportGuest,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: User;
  onImportGuest?: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<"export" | "revoke" | null>(null);
  let drafts = false;
  let guestWords = false;
  if (open) {
    try {
      drafts = Boolean(readStoredText("atlas-preserved-drafts-v1", user.id));
      const raw = readStoredText(storageKeys.words, null);
      guestWords = raw !== null && raw !== "[]";
    } catch {
      // Keep the data tools available when the browser rejects a storage read.
      drafts = true;
      guestWords = true;
    }
  }
  async function manage(action: "export" | "revoke") {
    const call = accountRequest(user.id);
    setBusy(true);
    setMessage("");
    try {
      const result = await call<{ owner?: string; format?: number; revoked?: boolean }>(
        "/api/account/" + action,
        { method: "POST", body: JSON.stringify({ owner: user.id, confirm: true }) },
      );
      if (action === "export") {
        if (result.owner !== user.id || result.format !== 1)
          throw new Error("Dışa aktarım doğrulanamadı.");
        downloadJson("atlas-hesap.json", JSON.stringify(result));
        setMessage(t("accountData.exportReady"));
      } else {
        if (!result.revoked) throw new Error("Oturum iptali doğrulanamadı.");
        const current = await supabase?.auth.getSession();
        if (current?.data.session?.user.id === user.id)
          await supabase?.auth.signOut({ scope: "local" });
        setMessage(t("accountData.revoked"));
      }
    } catch {
      setMessage(t("accountData.manageFailed"));
    } finally {
      setBusy(false);
      setConfirmation(null);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setMessage("");
        setConfirmation(null);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <div>
            <DialogTitle>{t("nav.account")}</DialogTitle>
            <DialogDescription>{t("accountData.manageDescription")}</DialogDescription>
          </div>
        </DialogHeader>
        <div className="space-y-5 p-4 sm:p-6">
          <div className="flex items-center gap-3 rounded-xl bg-muted/60 p-3.5">
            <Cloud aria-hidden="true" size={21} className="shrink-0 text-atlas-blue" />
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold">{user.email}</p>
              <p className="text-xs text-muted-foreground">{t("accountData.cloudHint")}</p>
            </div>
          </div>
          <section aria-label={t("accountData.sessions")} className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck size={16} aria-hidden="true" /> {t("accountData.sessions")}
            </h3>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setConfirmation("revoke")}
              >
                {t("accountData.revoke")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const result = await supabase?.auth.signOut({ scope: "local" });
                    if (result?.error) setMessage(t("accountData.signOutFailed"));
                    else onOpenChange(false);
                  } catch {
                    setMessage(t("accountData.signOutFailed"));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <LogOut size={16} /> {t("accountData.signOut")}
              </Button>
            </div>
          </section>
          <section
            aria-label={t("accountData.files")}
            className="space-y-2 border-t border-border pt-4"
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Download size={16} aria-hidden="true" /> {t("accountData.files")}
            </h3>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirmation("export")}
            >
              {t("accountData.export")}
            </Button>
            <p className="text-xs text-muted-foreground">{t("accountData.disabled")}</p>
          </section>
          {(drafts || (onImportGuest && guestWords)) && (
            <section
              aria-label={t("accountData.deviceFiles")}
              className="space-y-2 border-t border-border pt-4"
            >
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <HardDrive size={16} aria-hidden="true" /> {t("accountData.deviceFiles")}
              </h3>
              <div className="flex flex-wrap gap-2">
                {drafts && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      try {
                        const raw = readStoredText("atlas-preserved-drafts-v1", user.id);
                        if (raw === null) {
                          setMessage(t("accountData.noDrafts"));
                          return;
                        }
                        downloadJson("atlas-korunmus-taslaklar.json", raw);
                      } catch {
                        setMessage(t("accountData.draftsFailed"));
                      }
                    }}
                  >
                    {t("accountData.downloadDrafts")}
                  </Button>
                )}
                {onImportGuest && guestWords && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await onImportGuest();
                        setMessage(t("accountData.imported"));
                      } catch (error) {
                        setMessage(
                          error instanceof Error ? error.message : t("accountData.importFailed"),
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {t("accountData.importGuest")}
                  </Button>
                )}
              </div>
            </section>
          )}
          {confirmation && (
            <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-3">
              <p role="status" className="break-words text-sm">
                {t(
                  confirmation === "export"
                    ? "accountData.confirmExport"
                    : "accountData.confirmRevoke",
                  { account: user.email },
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setConfirmation(null)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  size="sm"
                  variant={confirmation === "revoke" ? "destructive" : "default"}
                  disabled={busy}
                  onClick={() => void manage(confirmation)}
                >
                  {t(
                    confirmation === "export"
                      ? "accountData.confirmDownload"
                      : "accountData.confirmEndSessions",
                  )}
                </Button>
              </div>
            </div>
          )}
          {message && (
            <p role="status" className="rounded-lg bg-muted p-3 text-sm leading-6 text-foreground">
              {message}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
