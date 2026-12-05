import type { ReactNode } from "react";
import { withOccurrenceKeys } from "@/shared/lib/occurrence-keys";
import { parseChatBlocks, parseChatInline } from "../model/chat-markdown";
import { EnglishChatSentenceTooltips } from "./english-chat-sentence-tooltips";

/** Model output is always rendered as React text nodes; no HTML injection. */
function renderInline(content: string): ReactNode[] {
  return parseChatInline(content).map((token, index) => {
    const key = `${index}-${token.kind}`;
    switch (token.kind) {
      case "strong":
        return (
          <strong key={key} className="font-bold">
            {token.text}
          </strong>
        );
      case "emphasis":
        return (
          <em key={key} className="italic">
            {token.text}
          </em>
        );
      case "code":
        return (
          <code
            key={key}
            className="rounded bg-[var(--atlas-ui-hover)] px-1 py-0.5 font-mono text-[0.9em]"
          >
            {token.text}
          </code>
        );
      case "link":
        return (
          <a
            key={key}
            href={token.url}
            target="_blank"
            rel="noopener noreferrer"
            className="break-words font-semibold text-[var(--atlas-ui-accent)] underline underline-offset-2 hover:decoration-2"
          >
            {token.text}
          </a>
        );
      default:
        return (
          <span key={key}>
            <EnglishChatSentenceTooltips text={token.text} />
          </span>
        );
    }
  });
}

export function ChatMessageMarkdown({ content }: { content: string }) {
  const blocks = parseChatBlocks(content);
  return (
    <div className="min-w-0 space-y-2.5 break-words text-sm leading-relaxed">
      {blocks.map((block, index): ReactNode => {
        const key = `${index}-${block.kind}`;
        switch (block.kind) {
          case "heading":
            return (
              <h3 key={key} className="text-sm font-bold leading-6">
                {renderInline(block.text)}
              </h3>
            );
          case "paragraph":
            return <p key={key}>{renderInline(block.text)}</p>;
          case "quote":
            return (
              <blockquote
                key={key}
                className="border-l-[3px] border-[var(--atlas-ui-control-border)] bg-[var(--atlas-ui-hover)] px-3 py-2"
              >
                {renderInline(block.text)}
              </blockquote>
            );
          case "list": {
            const ListTag = block.ordered ? "ol" : "ul";
            return (
              <ListTag
                key={key}
                className={`ml-5 space-y-1 pl-0 ${block.ordered ? "list-decimal" : "list-disc"} marker:text-[var(--atlas-ui-accent)]`}
              >
                {withOccurrenceKeys(block.items, (item) => item).map(({ item, key }) => (
                  <li key={key} className="pl-1">
                    {renderInline(item)}
                  </li>
                ))}
              </ListTag>
            );
          }
          case "code":
            return (
              <pre
                key={key}
                className="max-w-full overflow-x-auto rounded-xl bg-[var(--atlas-ui-hover)] p-3 text-xs leading-5"
              >
                <code>{block.text}</code>
              </pre>
            );
          case "rule":
            return <hr key={key} className="border-[var(--atlas-ui-border)]" />;
        }
        return null;
      })}
    </div>
  );
}
