import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useAppPreferences } from "@/shared/hooks/use-app-preferences";
import { useChatConversation } from "../hooks/use-chat-conversation";
import { useChatCorner } from "../hooks/use-chat-corner";
import { ChatComposer } from "./chat-composer";
import { ChatHeader } from "./chat-header";
import { ChatLauncher } from "./chat-launcher";
import { ChatTranscript } from "./chat-transcript";
import "./coach-dock.css";

export function AiChatWidget({
  onLogin,
  assessmentActive,
  owner,
}: {
  onLogin: () => void;
  assessmentActive: boolean;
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
  const placement = useChatCorner(widget, !open);
  const conversation = useChatConversation(owner, assessmentActive, setOpen);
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

  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const dock = widget.current;
    if (!viewport || !dock) return;
    function update() {
      if (!viewport || !dock) return;
      dock.style.setProperty(
        "--atlas-chat-keyboard-inset",
        `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`,
      );
    }
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      dock.style.removeProperty("--atlas-chat-keyboard-inset");
    };
  }, [open]);

  const close = useCallback((restoreFocus = true) => {
    returnFocus.current = restoreFocus;
    setMenuOpen(false);
    setOpen(false);
  }, []);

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

  return (
    <div
      ref={widget}
      className={`atlas-chat-dock ${mobileChatVisible ? "flex" : "hidden chat-wide:flex"}`}
      data-edge={placement.position.edge}
      data-panel-origin={placement.position.offset < 0.5 ? "top" : "bottom"}
      style={{ "--coach-position": placement.position.offset } as CSSProperties}
      data-open={open}
    >
      {panelMounted && (
        <section
          ref={panelRef}
          id={panelId}
          className="atlas-chat-panel"
          data-welcome={welcome && !assessmentActive}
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
              welcome={welcome && !assessmentActive}
              menuOpen={menuOpen}
              setMenuOpen={setMenuOpen}
              onClose={() => close()}
              onNewChat={conversation.newChat}
              onHistory={conversation.viewHistory}
            />
            {assessmentActive ? (
              <p role="status" className="px-5 py-4 text-sm text-muted-foreground">
                {t("chat.assessmentBlocked")}
              </p>
            ) : (
              <ChatTranscript
                conversation={conversation}
                welcome={welcome && !assessmentActive}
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
            disabled={assessmentActive || conversation.needsSignIn}
            busy={conversation.busy}
            error={Boolean(conversation.error)}
            onSubmit={() => void conversation.send()}
          />
        </section>
      )}
      {!open && (
        <ChatLauncher
          launcherRef={launcherRef}
          panelId={panelId}
          placement={placement}
          onOpen={() => {
            setMenuOpen(false);
            setPanelMounted(true);
            setOpen(true);
          }}
        />
      )}
    </div>
  );
}
