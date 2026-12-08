import {
  BookMarked,
  CalendarDays,
  CircleHelp,
  Home,
  LibraryBig,
  LogIn,
  Menu,
  Settings2,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AtlasLogo } from "@/shared/brand/atlas-logo";
import { useAppPreferences } from "@/shared/hooks/use-app-preferences";
import { AnimatedThemeToggler } from "@/shared/ui/animated-theme-toggler";
import { Button } from "@/shared/ui/button";
import { LearningMenu } from "./learning-menu";

export type AppScreen = "home" | "library" | "game" | "login" | "inspector" | "control-center";
interface AppHeaderProps {
  screen: AppScreen;
  studyCoachSlot?: ReactNode;
  onNavigate: (screen: AppScreen) => void;
  onOpenAccount: () => void;
  onOpenPlan: () => void;
  planActive: boolean;
  onOpenSettings: () => void;
  signedIn?: boolean;
  accountInitial?: string;
  showInspector?: boolean;
}
export function AppHeader({
  screen,
  studyCoachSlot,
  onNavigate,
  onOpenAccount,
  onOpenPlan,
  planActive,
  onOpenSettings,
  signedIn,
  accountInitial,
  showInspector = false,
}: AppHeaderProps) {
  const { t } = useTranslation();
  const { setTheme } = useAppPreferences();
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    function close(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setMenuOpen(false);
      menuButton.current?.focus();
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);
  useEffect(() => {
    if (!helpOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHelpOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [helpOpen]);
  function openHelp() {
    setMenuOpen(false);
    if (screen === "library" || screen === "game") {
      // The game route is lazy-loaded. If the help button is clicked before
      // GameSetup mounts, the event alone would be lost. Queue one request
      // until the game guide consumes it.
      if (screen === "game") sessionStorage.setItem("atlas:game-setup-help", "1");
      window.dispatchEvent(new Event("atlas:help-request"));
    } else {
      setHelpOpen((value) => !value);
    }
  }
  function goToGuide(next: "library" | "game") {
    sessionStorage.setItem(
      next === "library" ? "atlas:daily-plan-help" : "atlas:game-setup-help",
      "1",
    );
    setHelpOpen(false);
    go(next);
  }
  function go(next: AppScreen) {
    onNavigate(next);
    setMenuOpen(false);
    setHelpOpen(false);
  }
  return (
    <header className="atlas-header sticky top-0 z-40 border-b" data-screen={screen}>
      <div className="atlas-shell-width relative mx-auto flex min-h-16 w-full items-center gap-2 px-4 sm:gap-3 sm:px-7 md:flex-wrap md:gap-y-0 lg:px-10 xl:flex-nowrap">
        <button
          type="button"
          className="atlas-header__brand flex min-w-0 shrink-0 cursor-pointer items-center gap-2 rounded-lg text-left focus-visible:outline-offset-4"
          aria-label={t("nav.home")}
          onClick={() => go("home")}
        >
          <AtlasLogo variant="compass" className="size-9 shrink-0 sm:size-10" />
          <span className="flex min-w-0 flex-col justify-center gap-0.5">
            <span className="flex items-center gap-2">
              <strong className="whitespace-nowrap text-[23px] leading-none font-bold tracking-[-0.055em]">
                Atlas
              </strong>
            </span>
            <small className="block whitespace-nowrap text-[10px] font-bold leading-tight">
              YDS &amp; YÖKDİL
            </small>
          </span>
        </button>
        <Button
          ref={menuButton}
          className="atlas-header__control ml-auto md:hidden"
          variant="ghost"
          size="icon"
          aria-label={menuOpen ? t("nav.closeMenu") : t("nav.openMenu")}
          aria-expanded={menuOpen}
          aria-controls="main-navigation"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </Button>
        <nav
          id="main-navigation"
          aria-label={t("nav.main")}
          className={`atlas-header__nav ${menuOpen ? "absolute inset-x-0 top-full flex max-h-[calc(100dvh-4rem)] flex-col overflow-y-auto overscroll-contain border-b p-3 shadow-lg" : "hidden"} gap-1 md:static md:order-last md:flex md:basis-full md:flex-row md:max-h-none md:items-center md:justify-center md:overflow-visible md:border-0 md:bg-transparent md:p-0 md:pb-1 md:shadow-none xl:order-none xl:ml-auto xl:basis-auto xl:pb-0`}
        >
          <Button
            variant="ghost"
            aria-current={screen === "home" ? "page" : undefined}
            className="atlas-nav-item justify-start"
            onClick={() => go("home")}
          >
            <Home size={18} />
            <span className="atlas-nav-item__label">{t("nav.home")}</span>
          </Button>
          <Button
            variant="ghost"
            aria-current={planActive ? "page" : undefined}
            className="atlas-nav-item justify-start"
            onClick={() => {
              setMenuOpen(false);
              setHelpOpen(false);
              onOpenPlan();
            }}
          >
            <CalendarDays size={18} />
            <span className="atlas-nav-item__label">{t("nav.plan")}</span>
          </Button>
          <Button
            variant="ghost"
            aria-current={screen === "library" && !planActive ? "page" : undefined}
            className="atlas-nav-item justify-start"
            onClick={() => go("library")}
          >
            <LibraryBig size={18} />
            <span className="atlas-nav-item__label">{t("nav.library")}</span>
          </Button>
          <LearningMenu active={screen === "game"} onChoose={go} />
          {showInspector && (
            <Button
              variant="ghost"
              aria-current={screen === "inspector" ? "page" : undefined}
              className="atlas-nav-item justify-start"
              onClick={() => go("inspector")}
            >
              <BookMarked size={18} />
              <span className="atlas-nav-item__label">Word Inspector</span>
            </Button>
          )}
          <Button
            variant="ghost"
            className="atlas-header__control justify-start sm:hidden"
            onClick={openHelp}
          >
            <CircleHelp size={18} />
            {t("nav.help")}
          </Button>
          <Button
            variant="ghost"
            className="atlas-header__control justify-start sm:hidden"
            onClick={() => {
              onOpenSettings();
              setMenuOpen(false);
            }}
          >
            <Settings2 size={18} /> {t("nav.settings")}
          </Button>
        </nav>
        <div className="flex shrink-0 items-center gap-1 md:ml-auto md:min-h-14 xl:min-h-16">
          {studyCoachSlot}
          <AnimatedThemeToggler
            label={t("nav.toggleTheme")}
            getTheme={() => (document.documentElement.dataset.theme === "dark" ? "dark" : "light")}
            onThemeChange={setTheme}
          />
          <Button
            variant="ghost"
            size="icon"
            className="atlas-header__control hidden sm:inline-flex"
            aria-label={t("nav.settings")}
            title={t("nav.settings")}
            onClick={onOpenSettings}
          >
            <Settings2 size={20} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("nav.help")}
            className="atlas-header__control hidden sm:inline-flex"
            onClick={openHelp}
          >
            <CircleHelp size={20} />
          </Button>
          <Button
            variant="ghost"
            className={`atlas-header__control gap-2 px-2 sm:px-3 ${signedIn ? "" : "atlas-header__signin"}`}
            aria-label={signedIn ? t("nav.account") : t("nav.login")}
            onClick={onOpenAccount}
          >
            {signedIn ? (
              <span className="atlas-header__avatar grid size-8 place-items-center rounded-full text-sm">
                {accountInitial}
              </span>
            ) : (
              <LogIn size={18} />
            )}
            <span className="hidden sm:inline">{signedIn ? t("nav.account") : t("nav.login")}</span>
          </Button>
        </div>
        {helpOpen && (
          <div
            role="dialog"
            aria-label={t("nav.help")}
            className="atlas-header__popup absolute right-4 top-[calc(100%+8px)] z-50 max-h-[calc(100dvh-8rem)] w-[min(290px,calc(100vw-32px))] space-y-2 overflow-y-auto overscroll-contain rounded-xl border p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <strong className="text-sm">{t("nav.helpCenter")}</strong>
              <button
                type="button"
                className="atlas-header__control rounded-md p-1"
                aria-label={t("common.close")}
                onClick={() => setHelpOpen(false)}
              >
                <X size={17} />
              </button>
            </div>
            <button
              type="button"
              className="atlas-header__control w-full rounded-lg border border-[var(--atlas-ui-border)] px-3 py-2 text-left text-sm"
              onClick={() => goToGuide("library")}
            >
              {t("nav.helpDailyPlan")}
            </button>
            <button
              type="button"
              className="atlas-header__control w-full rounded-lg border border-[var(--atlas-ui-border)] px-3 py-2 text-left text-sm"
              onClick={() => goToGuide("game")}
            >
              {t("nav.helpGame")}
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
