import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useAppPreferences } from "@/shared/hooks/use-app-preferences";
import { Button } from "@/shared/ui/button";
import { useChatConversation } from "../hooks/use-chat-conversation";
import { useChatCorner } from "../hooks/use-chat-corner";
import { ChatComposer } from "./chat-composer";
import { ChatHeader } from "./chat-header";
import { ChatLauncher } from "./chat-launcher";
import { ChatTranscript } from "./chat-transcript";
import { CoachPortrait } from "./coach-portrait";
import "./coach-dock.css";

export function AiChatWidget({
  onLogin,
  inlineLauncher,
  assessmentActive,
  draftConflict = false,
  assessmentPending = false,
  bootstrapping = false,
  onOpenChange,
  onAssessment,
  onAssessmentRejected,
  onCancelAssessment,
  owner,
}: {
  onLogin: () => void;
  inlineLauncher?: HTMLElement | null;
  assessmentActive: boolean;
  draftConflict?: boolean;
  assessmentPending?: boolean;
  bootstrapping?: boolean;
  onOpenChange?: (open: boolean) => void;
  onAssessment?: () => void;
  onAssessmentRejected?: () => void;
  onCancelAssessment?: () => void;
  owner: string | null;
}) {
  const { t } = useTranslation();
  const { mobileChatVisible } = useAppPreferences();
  const [open, setOpen] = useState(false);
  const [panelMounted, setPanelMounted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const widget = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const returnFocus = useRef(false);
  const panelId = useId();
  const placement = useChatCorner(widget, launcherRef);
  const [serverBlocked, setServerBlocked] = useState(false);
  const blocked = assessmentActive || serverBlocked;
  const conversation = useChatConversation(owner, blocked || assessmentPending, () => {
    setServerBlocked(true);
    onAssessmentRejected?.();
  });
  const welcome = !(
    conversation.showHistory ||
    conversation.messages.length ||
    conversation.busy ||
    conversation.error ||
    conversation.needsSignIn
  );

  useLayoutEffect(() => {
    if (open) {
      closeRef.current?.focus({ preventScroll: true });
    } else if (returnFocus.current) {
      returnFocus.current = false;
      launcherRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  const close = useCallback(
    (restoreFocus = true) => {
      returnFocus.current = restoreFocus;
      setMenuOpen(false);
      setOpen(false);
      onOpenChange?.(false);
    },
    [onOpenChange],
  );

  useEffect(() => {
    if (!open) return;
    function closeOnOutsideClick(event: MouseEvent) {
      const panel = panelRef.current;
      if (panel && !event.composedPath().includes(panel)) close(false);
    }
    // The non-modal menu is portaled into the panel. Outside clicks keep their original target.
    document.addEventListener("click", closeOnOutsideClick, true);
    return () => document.removeEventListener("click", closeOnOutsideClick, true);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || menuOpen) return;
      if (
        document.querySelector(
          '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]',
        )
      )
        return;
      close();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open, menuOpen, close]);

  function openCoach() {
    setServerBlocked(false);
    setMenuOpen(false);
    setPanelMounted(true);
    setOpen(true);
    onOpenChange?.(true);
  }

  return createPortal(
    <div
      ref={widget}
      className={`atlas-chat-dock ${mobileChatVisible ? "flex" : "hidden chat-wide:flex"}`}
      inert={bootstrapping}
      data-edge={placement.position.edge}
      data-docked-bottom={placement.position.offset === 1}
      data-panel-origin={placement.position.offset < 0.5 ? "top" : "bottom"}
      style={{ "--coach-position": placement.position.offset } as CSSProperties}
      data-open={open}
    >
      {panelMounted && (
        <section
          ref={panelRef}
          id={panelId}
          className="atlas-chat-panel"
          data-welcome={welcome && !blocked && !assessmentPending}
          role="dialog"
          aria-label={t("chat.title")}
          aria-modal="false"
          aria-hidden={!open}
          inert={!open}
        >
          <div className="atlas-chat-surface relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <ChatHeader
              closeRef={closeRef}
              panelRef={panelRef}
              welcome={welcome && !blocked && !assessmentPending}
              menuOpen={menuOpen}
              setMenuOpen={setMenuOpen}
              onClose={() => close()}
              onNewChat={conversation.newChat}
              onHistory={conversation.viewHistory}
            />
            {blocked || assessmentPending ? (
              <div className="space-y-3 px-5 py-4">
                <p role="status" className="text-sm text-muted-foreground">
                  {t(
                    draftConflict
                      ? "dashboard.draftConflictDescription"
                      : blocked
                        ? "chat.assessmentBlocked"
                        : "chat.assessmentChecking",
                  )}
                </p>
                {blocked && onAssessment && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        close(false);
                        onAssessment();
                      }}
                    >
                      {t(draftConflict ? "dashboard.draftConflict" : "chat.assessmentResume")}
                    </Button>
                    {onCancelAssessment && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          close(false);
                          onCancelAssessment();
                        }}
                      >
                        {t("chat.assessmentCancel")}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <ChatTranscript
                conversation={conversation}
                welcome={welcome && !blocked && !assessmentPending}
                onLogin={() => {
                  close(false);
                  onLogin();
                }}
              />
            )}
          </div>
          <ChatComposer
            draft={conversation.draft}
            setDraft={conversation.setDraft}
            disabled={blocked || assessmentPending || conversation.needsSignIn}
            busy={conversation.busy}
            error={Boolean(conversation.error)}
            onSubmit={() => void conversation.send()}
          />
        </section>
      )}
      {inlineLauncher
        ? createPortal(
            <Button
              ref={launcherRef}
              className={`atlas-chat-launcher atlas-chat-launcher--inline ${mobileChatVisible ? "" : "hidden chat-wide:inline-flex"}`}
              variant="outline"
              size="icon"
              aria-haspopup="dialog"
              aria-controls={panelId}
              aria-expanded={open}
              aria-label={t("chat.launcher")}
              onClick={() => (open ? close() : openCoach())}
            >
              <CoachPortrait className="atlas-chat-portrait" />
            </Button>,
            inlineLauncher,
          )
        : !open && (
            <ChatLauncher
              launcherRef={launcherRef}
              panelId={panelId}
              placement={placement}
              onOpen={openCoach}
            />
          )}
    </div>,
    document.body,
  );
}
