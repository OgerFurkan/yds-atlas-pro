import { MessageCircleText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
export function ChatLauncher({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <Button
      variant="secondary"
      className="atlas-chat-launcher relative size-12 shrink-0 gap-2 rounded-full bg-card p-1 shadow-lg chat-wide:h-12 chat-wide:w-auto chat-wide:px-2.5"
      aria-expanded={false}
      aria-label={t("chat.launcher")}
      onClick={onOpen}
    >
      <img
        src="/brand/atlas-mascot.png"
        alt=""
        className="size-9 rounded-full bg-muted object-cover"
      />
      <span className="hidden text-sm chat-wide:inline">{t("chat.launcher")}</span>
      <span
        aria-hidden="true"
        className="absolute -right-0.5 -bottom-0.5 grid size-5 place-items-center rounded-full bg-atlas-navy text-card [&_svg]:size-3 chat-wide:static chat-wide:bg-transparent chat-wide:text-atlas-blue chat-wide:[&_svg]:size-4"
      >
        {<MessageCircleText />}
      </span>
    </Button>
  );
}
