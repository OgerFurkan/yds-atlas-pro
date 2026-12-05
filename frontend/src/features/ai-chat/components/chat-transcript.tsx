import { BookOpen, ChevronRight, GraduationCap, LoaderCircle, Sparkles } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { withOccurrenceKeys } from "@/shared/lib/occurrence-keys";
import { Button } from "@/shared/ui/button";
import type { useChatConversation } from "../hooks/use-chat-conversation";
import { ChatHistoryPanel } from "./chat-history-panel";
import { ChatMessageMarkdown } from "./chat-message-markdown";

export function ChatTranscript({
  conversation,
  welcome,
  onLogin,
}: {
  conversation: ReturnType<typeof useChatConversation>;
  welcome: boolean;
  onLogin: () => void;
}) {
  const { t } = useTranslation();
  const {
    messages,
    busy,
    error,
    showHistory,
    history,
    setHistory,
    openHistoryConversation,
    send,
    retryCount,
    retryMessages,
    needsSignIn,
  } = conversation;
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    const view = transcript.current;
    if (view && follow.current && !showHistory && (messages.length || busy || error)) {
      view.scrollTop = view.scrollHeight;
    }
  }, [messages, busy, error, showHistory]);
  const suggestions = t("chat.suggestions", { returnObjects: true }) as string[];
  const suggestionIcons = [BookOpen, Sparkles, GraduationCap];

  return (
    <section
      ref={transcript}
      aria-label={t("chat.history")}
      tabIndex={welcome ? undefined : 0}
      className="atlas-chat-transcript min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3 py-3 sm:px-4"
      onScroll={({ currentTarget: view }) => {
        follow.current = view.scrollHeight - view.scrollTop - view.clientHeight < 48;
      }}
    >
      {showHistory && (
        <ChatHistoryPanel
          history={history}
          setHistory={setHistory}
          onOpen={openHistoryConversation}
        />
      )}
      {welcome && (
        <div className="atlas-chat-welcome">
          <h2>{t("chat.greeting")}</h2>
          <div className="atlas-chat-suggestions">
            {suggestions.map((suggestion, index) => {
              const Icon = suggestionIcons[index] ?? Sparkles;
              return (
                <button
                  type="button"
                  key={suggestion}
                  className="atlas-chat-suggestion"
                  onClick={() => void send(suggestion)}
                >
                  <Icon size={17} className="atlas-chat-accent shrink-0" aria-hidden="true" />
                  <span>{suggestion}</span>
                  <ChevronRight size={13} className="atlas-chat-muted" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <img
            className="atlas-chat-welcome__portrait"
            src="/brand/atlas-coach-welcome.webp"
            alt=""
            width={340}
            height={417}
          />
        </div>
      )}
      {!showHistory &&
        withOccurrenceKeys(messages, (message) =>
          JSON.stringify([message.role, message.content]),
        ).map(({ item: message, key }) => (
          <div
            key={key}
            data-role={message.role}
            className={`atlas-chat-message flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {message.role === "user" ? (
              <p className="atlas-chat-user max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md px-3.5 py-2 text-sm leading-6">
                {message.content}
              </p>
            ) : (
              <div className="atlas-chat-assistant min-w-0 max-w-[93%] rounded-2xl rounded-bl-md px-3.5 py-2.5">
                <ChatMessageMarkdown content={message.content} />
              </div>
            )}
          </div>
        ))}
      {busy && (
        <div className="atlas-chat-muted flex items-center gap-2 text-xs" role="status">
          <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" />
          {retryCount > 0 ? t("chat.retrying", { count: retryCount }) : t("chat.thinking")}
        </div>
      )}
      {error && (
        <div className="atlas-chat-error rounded-xl p-3" role="alert">
          <p className="text-xs leading-5">{error}</p>
          {retryMessages && !needsSignIn && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="atlas-chat-control mt-2"
              disabled={busy}
              onClick={() => void send("", retryMessages)}
            >
              {t("chat.retrySameQuestion")}
            </Button>
          )}
        </div>
      )}
      {needsSignIn && (
        <div className="atlas-chat-signin rounded-xl p-3 text-sm">
          <p>{t("chat.loginRequired")}</p>
          <Button
            className="atlas-chat-send mt-2"
            size="sm"
            onClick={() => {
              onLogin();
            }}
          >
            {t("chat.signIn")}
          </Button>
        </div>
      )}
    </section>
  );
}
