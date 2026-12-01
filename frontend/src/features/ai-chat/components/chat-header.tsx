import { ChevronDown, History, Plus, X } from "lucide-react";
import { type Ref, type RefObject, useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { CoachPortrait } from "./coach-portrait";

export function ChatHeader({
  closeRef,
  panelRef,
  welcome,
  menuOpen,
  setMenuOpen,
  onClose,
  onNewChat,
  onHistory,
}: {
  closeRef: Ref<HTMLButtonElement>;
  panelRef: RefObject<HTMLElement | null>;
  welcome: boolean;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  onClose: () => void;
  onNewChat: () => void;
  onHistory: () => void;
}) {
  const { t } = useTranslation();
  const subtitleId = useId();
  return (
    <header className="atlas-chat-header relative z-10 flex shrink-0 items-center gap-2 px-3 sm:px-4">
      {!welcome && <CoachPortrait className="atlas-chat-portrait atlas-chat-header__portrait" />}
      <DropdownMenu modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="atlas-chat-header__menu-trigger flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl px-2 text-sm font-bold"
            aria-label={t("chat.coachName")}
            aria-describedby={welcome ? undefined : subtitleId}
          >
            <span className="grid min-w-0 gap-0.5 text-start leading-tight">
              <span>{t("chat.coachName")}</span>
              {!welcome && (
                <span id={subtitleId} className="atlas-chat-muted text-xs font-medium">
                  {t("chat.subtitle")}
                </span>
              )}
            </span>
            <ChevronDown size={15} className="shrink-0" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="atlas-chat-menu"
          portalContainer={panelRef.current}
          align="start"
          sideOffset={6}
          collisionPadding={12}
        >
          <DropdownMenuItem className="atlas-chat-menu__item" onSelect={onNewChat}>
            <Plus aria-hidden="true" />
            {t("chat.newChat")}
          </DropdownMenuItem>
          <DropdownMenuItem className="atlas-chat-menu__item" onSelect={onHistory}>
            <History aria-hidden="true" />
            {t("chat.history")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        ref={closeRef}
        variant="ghost"
        size="icon"
        className="atlas-chat-header__close ml-auto size-11 shrink-0 rounded-xl"
        aria-label={t("chat.close")}
        onClick={onClose}
      >
        <X size={19} />
      </Button>
    </header>
  );
}
