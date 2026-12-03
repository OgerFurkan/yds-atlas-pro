import { Monitor, Moon, RefreshCw, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { checkAiHealth, useAiHealth } from "@/shared/hooks/use-ai-health";
import {
  type AppLanguage,
  type ColorTheme,
  useAppPreferences,
} from "@/shared/hooks/use-app-preferences";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";

export function PreferencesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const { language, theme, setLanguage, setTheme, mobileChatVisible, setMobileChatVisible } =
    useAppPreferences();
  const { phase, health } = useAiHealth(open);
  const connection = phase === "ready" ? "connected" : phase;
  const ai =
    phase !== "ready" || !health
      ? phase
      : (health.aiAvailability ?? (health.aiConfigured ? "unverified" : "not-configured"));
  const themes: { value: ColorTheme; label: string; icon: typeof Sun }[] = [
    { value: "light", label: t("settings.light"), icon: Sun },
    { value: "dark", label: t("settings.dark"), icon: Moon },
    { value: "system", label: t("settings.system"), icon: Monitor },
  ];
  const languages: { value: AppLanguage; label: string }[] = [
    { value: "tr", label: t("settings.turkish") },
    { value: "en", label: t("settings.english") },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader className="pr-14 max-sm:pr-12">
          <div className="min-w-0">
            <DialogTitle className="break-words">{t("settings.title")}</DialogTitle>
            <DialogDescription>{t("settings.description")}</DialogDescription>
          </div>
        </DialogHeader>
        <div className="space-y-5 p-4 sm:p-6">
          <div className="space-y-5 divide-y divide-border">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-atlas-ink">
                {t("settings.language")}
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {languages.map((option) => (
                  <Button
                    key={option.value}
                    type="button"
                    variant={language === option.value ? "default" : "outline"}
                    aria-pressed={language === option.value}
                    onClick={() => setLanguage(option.value)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </fieldset>
            <fieldset className="pt-4">
              <legend className="mb-2 text-sm font-semibold text-atlas-ink">
                {t("settings.theme")}
              </legend>
              <div className="grid grid-cols-3 gap-2">
                {themes.map(({ value, label, icon: Icon }) => (
                  <Button
                    key={value}
                    type="button"
                    className="h-auto min-w-0 flex-col gap-1 px-1 py-2 text-xs aria-pressed:border-atlas-blue aria-pressed:bg-muted aria-pressed:ring-1 aria-pressed:ring-atlas-blue sm:text-sm"
                    variant={theme === value ? "secondary" : "outline"}
                    aria-pressed={theme === value}
                    onClick={() => setTheme(value)}
                  >
                    <Icon size={16} /> {label}
                  </Button>
                ))}
              </div>
            </fieldset>
          </div>
          <label className="flex min-h-11 items-center gap-3 rounded-xl border border-border px-4 py-2 text-sm text-foreground chat-wide:hidden">
            <input
              type="checkbox"
              checked={mobileChatVisible}
              onChange={(e) => setMobileChatVisible(e.target.checked)}
              className="size-5 accent-primary"
            />
            {t("chat.showMobileBubble")}
          </label>
          <section aria-label={t("status.heading")} className="rounded-xl bg-muted/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{t("status.heading")}</h3>
              <Button
                size="sm"
                variant="ghost"
                disabled={phase === "checking"}
                onClick={() => void checkAiHealth()}
              >
                <RefreshCw size={14} /> {t("status.recheck")}
              </Button>
            </div>
            <dl className="mt-2 divide-y divide-border text-sm" aria-live="polite">
              <div className="grid gap-1 py-2 sm:grid-cols-[9rem_1fr]">
                <dt className="font-medium">{t("status.connection")}</dt>
                <dd className="text-muted-foreground">{t(`status.${connection}`)}</dd>
              </div>
              <div className="grid gap-1 pt-2 sm:grid-cols-[9rem_1fr]">
                <dt className="font-medium">{t("status.ai")}</dt>
                <dd className="text-muted-foreground">{t(`status.aiState.${ai}`)}</dd>
              </div>
            </dl>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
