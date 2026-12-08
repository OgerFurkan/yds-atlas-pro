import { useTranslation } from "react-i18next";
import { AiChatWidget } from "@/features/ai-chat/components/ai-chat-widget";
import { DashboardPage } from "@/features/dashboard/components/dashboard-page";
import { AppFooter } from "./app-footer";
import { AppHeader } from "./app-header";

const noOp = () => {};

export function AppStartup({ now }: { now: Date }) {
  const { t } = useTranslation();
  return (
    <div className="focused-home-shell flex min-h-dvh flex-col bg-atlas-canvas">
      <div inert>
        <AppHeader
          screen="home"
          planActive={false}
          onNavigate={noOp}
          onOpenAccount={noOp}
          onOpenSettings={noOp}
          onOpenPlan={noOp}
        />
      </div>
      <main
        className="mx-auto atlas-shell-width w-full min-w-0 flex-1 px-4 pt-3 pb-8 sm:px-7 sm:pt-6 lg:px-10"
        aria-busy="true"
      >
        <p className="sr-only" role="status">
          {t("dashboard.sessionLoading")}
        </p>
        <DashboardPage
          bootstrapping
          now={now}
          words={[]}
          libraryReady={false}
          discovery={{
            owner: null,
            save: async () => ({ added: 0, duplicates: 0 }),
            onLogin: noOp,
          }}
          onGoalChange={async () => false}
          onOpenLibrary={noOp}
          onStartLearning={noOp}
          celebrationDay={null}
          onCelebrated={noOp}
          onOpenPlan={noOp}
        />
      </main>
      <AppFooter />
      <AiChatWidget owner={null} onLogin={noOp} assessmentActive={false} bootstrapping />
    </div>
  );
}
