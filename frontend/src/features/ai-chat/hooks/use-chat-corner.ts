import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

const positionKey = "yds-atlas-coach-edge-v2";
const legacyCornerKey = "yds-atlas-coach-corner-v1";
type Position = { edge: "left" | "right"; offset: number };
const defaultPosition: Position = { edge: "right", offset: 1 };

function limit(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function readPosition(): Position | null {
  try {
    const raw = localStorage.getItem(positionKey);
    if (raw) {
      const value = JSON.parse(raw);
      if (
        (value?.edge === "left" || value?.edge === "right") &&
        typeof value.offset === "number" &&
        Number.isFinite(value.offset)
      )
        return { edge: value.edge, offset: limit(value.offset, 0, 1) };
    }
    const legacy = localStorage.getItem(legacyCornerKey);
    if (legacy && /^(top|bottom)-(left|right)$/.test(legacy)) {
      return {
        edge: legacy.endsWith("left") ? "left" : "right",
        offset: legacy.startsWith("top") ? 0 : 1,
      };
    }
  } catch {
    // The launcher still works with device storage disabled.
  }
  return null;
}

export function useChatCorner(dock: RefObject<HTMLDivElement | null>, launcherVisible: boolean) {
  const [saved, setSaved] = useState(readPosition);
  const position = saved ?? defaultPosition;
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    rect: DOMRect;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);

  useLayoutEffect(() => {
    const shell = dock.current;
    const main = document.querySelector("main");
    const button = shell?.querySelector<HTMLButtonElement>(".atlas-chat-launcher");
    if (!launcherVisible || !shell || !main || !button) return;
    const viewport = window.visualViewport;
    let frame = 0;
    let applied = "";

    function align() {
      frame = 0;
      if (!shell || !main || !button || gesture.current || !button.isConnected) return;
      const track = shell.getBoundingClientRect();
      const bubble = button.getBoundingClientRect();
      if (!bubble.width || !bubble.height) return;
      const preferred = track.top + Math.max(0, track.height - bubble.height) * position.offset;
      const min = Math.max(track.top, viewport?.offsetTop ?? 0);
      const max =
        Math.min(track.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)) -
        bubble.height;
      if (max < min) return;

      const mainRect = main.getBoundingClientRect();
      const blocked: { start: number; end: number }[] = [];
      if (mainRect.left < bubble.right && mainRect.right > bubble.left) {
        for (const action of main.querySelectorAll(
          "button, a[href], input, select, textarea, [tabindex='0'], [data-coach-avoid]",
        )) {
          const rect = action.getBoundingClientRect();
          if (
            rect.width === 0 ||
            rect.height === 0 ||
            rect.right <= bubble.left ||
            rect.left >= bubble.right ||
            rect.bottom < min ||
            rect.top > max + bubble.height ||
            action.closest("[hidden], [inert], [aria-hidden='true']") ||
            getComputedStyle(action).visibility !== "visible"
          )
            continue;
          blocked.push({ start: rect.top - bubble.height - 6, end: rect.bottom + 6 });
        }
      }
      const chosen = limit(preferred, min, max);
      const nearest = [chosen, min, max, ...blocked.flatMap(({ start, end }) => [start, end])]
        .filter(
          (top) =>
            top >= min &&
            top <= max &&
            blocked.every(({ start, end }) => top <= start || top >= end),
        )
        .reduce<number | null>(
          (best, top) =>
            best === null || Math.abs(top - chosen) < Math.abs(best - chosen) ? top : best,
          null,
        );
      const offset = `${(nearest ?? chosen) - preferred}px`;
      if (applied !== offset) {
        applied = offset;
        shell.style.setProperty("--coach-avoid-offset", offset);
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(align);
    }
    const sizeObserver = new ResizeObserver(schedule);
    sizeObserver.observe(main);
    sizeObserver.observe(shell);
    const layoutObserver = new MutationObserver(schedule);
    layoutObserver.observe(main, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-expanded", "data-answered", "data-reviewing", "hidden", "inert"],
    });
    layoutObserver.observe(shell, { attributes: true, attributeFilter: ["data-edge"] });
    align();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    shell.addEventListener("lostpointercapture", schedule);
    return () => {
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      layoutObserver.disconnect();
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      shell.removeEventListener("lostpointercapture", schedule);
      shell.style.removeProperty("--coach-avoid-offset");
    };
  }, [dock, launcherVisible, position.offset]);

  function place(next: Position) {
    setSaved(next);
    try {
      localStorage.setItem(positionKey, JSON.stringify(next));
    } catch {
      // Keep the positioning for this session.
    }
  }

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || !dock.current) return;
    suppressClick.current = false;
    gesture.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      rect: event.currentTarget.getBoundingClientRect(),
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    const shell = dock.current;
    if (drag?.id !== event.pointerId || !shell) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 8) return;
    drag.moved = true;
    shell.dataset.dragging = "true";
    const track = shell.getBoundingClientRect();
    const x = limit(dx, -drag.rect.left, window.innerWidth - drag.rect.right);
    const y = limit(dy, track.top - drag.rect.top, track.bottom - drag.rect.bottom);
    event.currentTarget.style.translate = `${x}px ${y}px`;
  }

  function finish(event: PointerEvent<HTMLButtonElement>, drop: boolean) {
    const drag = gesture.current;
    if (drag?.id !== event.pointerId) return;
    gesture.current = null;
    const shell = dock.current;
    event.currentTarget.style.removeProperty("translate");
    if (shell) delete shell.dataset.dragging;
    if (!drag.moved) return;
    suppressClick.current = true;
    if (!drop || !shell) return;
    const track = shell.getBoundingClientRect();
    const travel = Math.max(1, track.height - drag.rect.height);
    const centreX = drag.rect.left + drag.rect.width / 2 + event.clientX - drag.x;
    place({
      edge: centreX < window.innerWidth / 2 ? "left" : "right",
      offset: limit((drag.rect.top + event.clientY - drag.y - track.top) / travel, 0, 1),
    });
  }

  function consumeDragClick(event: MouseEvent<HTMLButtonElement>) {
    const dragged = suppressClick.current && event.detail !== 0;
    suppressClick.current = false;
    return dragged;
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) return;
    event.preventDefault();
    if (key === "ArrowLeft" || key === "ArrowRight") {
      place({ ...position, edge: key === "ArrowLeft" ? "left" : "right" });
      return;
    }
    const travel = Math.max(
      1,
      (dock.current?.clientHeight ?? 0) - event.currentTarget.offsetHeight,
    );
    const step = (key === "ArrowUp" ? -32 : 32) / travel;
    place({ ...position, offset: limit(position.offset + step, 0, 1) });
  }

  return {
    position,
    launcherEvents: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (event: PointerEvent<HTMLButtonElement>) => finish(event, true),
      onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => finish(event, false),
      onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => finish(event, false),
      onKeyDown,
    },
    consumeDragClick,
  };
}
