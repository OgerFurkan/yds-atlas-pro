import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AppScreen } from "@/app/components/app-header";
import { AppStartup } from "@/app/components/app-startup";
import { AppWorkspace } from "@/app/components/app-workspace";
import { useHashScreen } from "@/app/hooks/use-hash-screen";
import { AccountWorkspace } from "@/features/account/components/account-workspace";
import { LoginPage } from "@/features/auth/components/login-page";
import { useAuth } from "@/features/auth/hooks/use-auth";
import {
  useDashboardClock,
  useDashboardSummary,
} from "@/features/dashboard/hooks/use-dashboard-summary";
import { localDateKey } from "@/shared/lib/istanbul-date";

const ControlCenter = lazy(() => import("@/features/control-center/components/control-center"));

export default function App() {
  const { t } = useTranslation();
  const auth = useAuth();
  const { screen, navigate } = useHashScreen();
  const now = useDashboardClock(screen === "home");
  const [dashboardRefresh, setDashboardRefresh] = useState(0);
  const dashboard = useDashboardSummary(
    screen === "home" && !auth.loading ? (auth.user?.id ?? null) : null,
    null,
    null,
    localDateKey(now),
    dashboardRefresh,
  );
  const refreshDashboard = () => setDashboardRefresh((value) => value + 1);
  const returnScreen = useRef<AppScreen>(screen === "login" ? "home" : screen);
  const openLogin = useCallback(() => {
    returnScreen.current = screen === "login" ? "home" : screen;
    navigate("login");
  }, [screen, navigate]);
  const finishLogin = useCallback(() => navigate(returnScreen.current), [navigate]);
  const homeLoading = screen === "home" && <AppStartup now={now} />;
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
      {(api, initial, draftNotice) => (
        <AppWorkspace
          auth={auth}
          api={api}
          initial={initial}
          draftNotice={draftNotice}
          onLogin={openLogin}
          now={now}
          dashboard={dashboard}
          onRefreshDashboard={refreshDashboard}
        />
      )}
    </AccountWorkspace>
  );
}
