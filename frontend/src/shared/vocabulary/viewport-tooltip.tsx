import { type FocusEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

type TooltipPlacement = {
  anchor: HTMLElement;
  x: number;
  y: number;
  below: boolean;
  maxHeight: number;
  width: number;
  sheet: boolean;
};

/** A fixed portal escapes card/dialog overflow, and follows the anchored word on scroll. */
export function ViewportTooltip({
  anchor,
  id,
  children,
  onEscape,
  onPointerEnter,
  onBlur,
  onPointerLeave,
}: {
  anchor: HTMLElement | null;
  id: string;
  children: ReactNode;
  onEscape: () => void;
  onBlur: (event: FocusEvent<HTMLElement>) => void;
  onPointerEnter: () => void;
  onPointerLeave: (event: PointerEvent) => void;
}) {
  const { t } = useTranslation();
  const portal = useRef<HTMLSpanElement>(null);
  const [placement, setPlacement] = useState<TooltipPlacement | null>(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const boundary = document.createElement("div");
    boundary.className = "atlas-tooltip-boundary";
    document.body.appendChild(boundary);
    const viewport = window.visualViewport;
    function align() {
      if (!anchor?.isConnected) {
        setPlacement(null);
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const safe = boundary.getBoundingClientRect();
      const top =
        Math.max(
          safe.top,
          viewport?.offsetTop ?? 0,
          document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0,
        ) + 8;
      const bottom =
        Math.min(safe.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)) - 8;
      const left = Math.max(safe.left, viewport?.offsetLeft ?? 0) + 10;
      const right =
        Math.min(safe.right, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth)) - 10;
      if (rect.bottom <= top || rect.top >= bottom || right <= left) {
        setPlacement(null);
        return;
      }
      const sentence =
        anchor.closest("[data-testid=english-sentence-tooltips]")?.getBoundingClientRect() ?? rect;
      const belowEdge = bottom - sentence.bottom >= 188 ? sentence.bottom : rect.bottom;
      const aboveEdge = sentence.top - top >= 188 ? sentence.top : rect.top;
      const belowSpace = bottom - belowEdge - 8;
      const aboveSpace = aboveEdge - top - 8;
      const sheet =
        Math.max(belowSpace, aboveSpace) < 180 &&
        bottom - rect.bottom >= rect.top - top &&
        matchMedia("(pointer: coarse)").matches;
      const below = belowSpace >= 230 || belowSpace >= aboveSpace;
      const width = sheet ? Math.min(right - left, 400) : Math.min(272, right - left);
      const x = sheet
        ? (left + right) / 2
        : Math.max(left + width / 2, Math.min(right - width / 2, rect.left + rect.width / 2));
      const coach = document.querySelector<HTMLElement>(
        ".atlas-chat-dock[data-open=true] .atlas-chat-panel, .atlas-chat-launcher",
      );
      const obstacle =
        coach?.getClientRects().length &&
        !coach.contains(anchor) &&
        getComputedStyle(coach).visibility === "visible"
          ? coach.getBoundingClientRect()
          : null;
      const sheetOverlapsCoach =
        sheet && obstacle && x + width / 2 > obstacle.left && x - width / 2 < obstacle.right;
      const sheetBottom = sheetOverlapsCoach ? Math.min(bottom, obstacle.top - 8) : bottom;
      const options = [
        {
          x,
          y: sheet ? sheetBottom : below ? belowEdge + 8 : aboveEdge - 8,
          below: !sheet && below,
        },
        { x, y: belowEdge + 8, below: true },
        { x, y: aboveEdge - 8, below: false },
      ];
      if (obstacle) {
        for (const lateral of [obstacle.left - width / 2 - 8, obstacle.right + width / 2 + 8]) {
          if (lateral - width / 2 >= left && lateral + width / 2 <= right) {
            options.push({ ...options[0], x: lateral });
          }
        }
      }
      function available(option: (typeof options)[number]) {
        let edge = option.below ? bottom : top;
        if (sheet && option === options[0]) edge = Math.max(edge, rect.bottom + 8);
        if (
          obstacle &&
          option.x + width / 2 > obstacle.left &&
          option.x - width / 2 < obstacle.right
        ) {
          if (option.y > obstacle.top && option.y < obstacle.bottom) return 0;
          if (option.below && obstacle.top >= option.y) edge = Math.min(edge, obstacle.top - 8);
          if (!option.below && obstacle.bottom <= option.y)
            edge = Math.max(edge, obstacle.bottom + 8);
        }
        return Math.max(0, option.below ? edge - option.y : option.y - edge);
      }
      const choice =
        options.find(
          (option) => available(option) >= (sheet && option === options[0] ? 48 : 176),
        ) ??
        options.reduce((best, option) => (available(option) > available(best) ? option : best));
      setPlacement({
        anchor,
        ...choice,
        width,
        sheet: sheet && choice === options[0],
        maxHeight: Math.max(1, Math.min(320, available(choice))),
      });
    }
    align();
    const dock = document.querySelector(".atlas-chat-dock");
    const observer = new MutationObserver(align);
    if (dock) {
      observer.observe(dock, {
        attributes: true,
        attributeFilter: ["data-edge", "data-open", "style"],
      });
    }
    viewport?.addEventListener("resize", align);
    viewport?.addEventListener("scroll", align);
    window.addEventListener("resize", align);
    window.addEventListener("scroll", align, true);
    return () => {
      observer.disconnect();
      boundary.remove();
      viewport?.removeEventListener("resize", align);
      viewport?.removeEventListener("scroll", align);
      window.removeEventListener("resize", align);
      window.removeEventListener("scroll", align, true);
    };
  }, [anchor]);
  const visible = placement !== null && placement.anchor === anchor;
  useLayoutEffect(() => {
    const node = portal.current;
    if (!visible || !node || typeof node.showPopover !== "function") return;
    node.showPopover();
    return () => {
      if (node.matches(":popover-open")) node.hidePopover();
    };
  }, [visible]);
  if (!visible || !placement || typeof document === "undefined") return null;
  return createPortal(
    <span
      id={id}
      ref={portal}
      popover="manual"
      onBlur={onBlur}
      role="dialog"
      aria-label={t("sentenceLookup.title")}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onEscape();
      }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={(event) => onPointerLeave(event.nativeEvent)}
      data-testid="sentence-word-definition"
      data-layout={placement.sheet ? "sheet" : "popover"}
      style={{
        position: "fixed",
        inset: "auto",
        margin: 0,
        top: placement.y,
        left: placement.x,
        width: placement.width,
        maxHeight: placement.maxHeight,
        overflowY: "auto",
      }}
      className={
        "z-[9999] block w-max rounded-xl border border-border bg-popover px-4 py-3 text-left text-sm font-normal leading-5 text-popover-foreground shadow-lg -translate-x-1/2 " +
        (placement.below ? "" : "-translate-y-full")
      }
    >
      {children}
    </span>,
    anchor?.closest('[role="dialog"]') ?? document.body,
  );
}
