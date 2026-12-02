import { lazy, Suspense, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { AppScreen } from "@/app/components/app-header";
import { AppWorkspace } from "@/app/components/app-workspace";
import { useHashScreen } from "@/app/hooks/use-hash-screen";
import { AccountWorkspace } from "@/features/account/components/account-workspace";
import { DailyGoalHero } from "@/features/dashboard/components/daily-goal-hero";
import "@/features/dashboard/components/focused-hero.css";
import { LoginPage } from "@/features/auth/components/login-page";
import { useAuth } from "@/features/auth/hooks/use-auth";

import { dateParts } from "@/shared/lib/istanbul-date";

const ControlCenter = lazy(() => import("@/features/control-center/components/control-center"));

export default function App() {
  const { t, i18n } = useTranslation();
  const auth = useAuth();
  const { screen, navigate } = useHashScreen();
  const returnScreen = useRef<AppScreen>(screen === "login" ? "home" : screen);
  const openLogin = useCallback(() => {
    returnScreen.current = screen === "login" ? "home" : screen;
    navigate("login");
  }, [screen, navigate]);
  const finishLogin = useCallback(() => navigate(returnScreen.current), [navigate]);
  const homeLoading = screen === "home" && (
    <main className="focused-home-shell mx-auto atlas-shell-width w-full px-4 pt-3 sm:px-7 sm:pt-6 lg:px-10">
      <div className="focused-dashboard">
        <DailyGoalHero
          progress={{ status: "loading" }}
          dateLabel={
            dateParts(new Date(), i18n.resolvedLanguage === "en" ? "en-US" : "tr-TR").label
          }
          bootstrapping
        />
      </div>
    </main>
  );
  if (auth.loading)
    return (
      homeLoading || (
        <p role="status" className="py-20 text-center text-atlas-navy">
          {t("dashboard.sessionLoading")}
        </p>
      )
    );
  if (screen === "login" || auth.recovering)
    return (
      <LoginPage
        user={auth.user}
        recovering={auth.recovering}
        onSuccess={finishLogin}
        onRecovered={() => auth.setRecovering(false)}
        onBack={() => {
          auth.setRecovering(false);
          navigate("home");
        }}
      />
    );
  if (screen === "control-center")
    return auth.user ? (
      <Suspense fallback={<p role="status">Yönetim alanı açılıyor…</p>}>
        <ControlCenter key={auth.user.id} owner={auth.user.id} />
      </Suspense>
    ) : (
      <main className="p-8">
        <button type="button" onClick={openLogin}>
          Yönetim için giriş yap
        </button>
      </main>
    );
  return (
    <AccountWorkspace
      key={auth.user?.id ?? "guest"}
      userId={auth.user?.id ?? null}
      loadingFallback={homeLoading}
    >
      {(api, initial) => (
        <AppWorkspace auth={auth} api={api} initial={initial} onLogin={openLogin} />
      )}
    </AccountWorkspace>
  );
}
