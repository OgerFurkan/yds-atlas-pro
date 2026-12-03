import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ATLAS_MOTION } from "@/shared/lib/atlas-motion";

const positionKey = "yds-atlas-coach-edge-v2";
const legacyCornerKey = "yds-atlas-coach-corner-v1";
type Position = { edge: "left" | "right"; offset: number };
type Drag = {
  id: number;
  x: number;
  y: number;
  rect: DOMRect;
  bounds: DOMRect;
  moved: boolean;
};
const defaultPosition: Position = { edge: "right", offset: 1 };
const limit = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function readPosition(): Position {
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
  return defaultPosition;
}

// Measure the stable layout track only for input. The visible track stays bounded by CSS.
function stableTravel(shell: HTMLDivElement) {
  return Math.max(1, Number.parseFloat(getComputedStyle(shell, "::before").height) || 0);
}

function dragDelta(drag: Drag, bounds: DOMRect, x: number, y: number) {
  return {
    x: limit(x - drag.x, bounds.left - drag.rect.left, bounds.right - drag.rect.right),
    y: limit(y - drag.y, bounds.top - drag.rect.top, bounds.bottom - drag.rect.bottom),
  };
}

export function useChatCorner(
  dock: RefObject<HTMLDivElement | null>,
  launcher: RefObject<HTMLButtonElement | null>,
) {
  const [position, setPosition] = useState(readPosition);
  const gesture = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const snapFrom = useRef<{ rect: DOMRect; position: Position } | null>(null);
  const snap = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const shell = dock.current;
    const viewport = window.visualViewport;
    if (!shell || !viewport) return;
    let frame: number | undefined;
    let previous: number[] = [];
    const properties = ["left", "top", "width", "height"];
    function sync() {
      frame = undefined;
      if (!shell || !viewport) return;
      const values = [viewport.offsetLeft, viewport.offsetTop, viewport.width, viewport.height];
      values.forEach((value, index) => {
        if (value !== previous[index])
          shell.style.setProperty(`--coach-viewport-${properties[index]}`, `${value}px`);
      });
      if (gesture.current && values.some((value, index) => value !== previous[index]))
        gesture.current.bounds = shell.getBoundingClientRect();
      previous = values;
    }
    function schedule() {
      frame ??= requestAnimationFrame(sync);
    }
    sync();
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule, { passive: true });
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
    };
  }, [dock]);

  useLayoutEffect(() => {
    const button = launcher.current;
    const pending = snapFrom.current;
    if (!button || pending?.position !== position) return;
    snapFrom.current = null;
    button.style.removeProperty("translate");
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = button.getBoundingClientRect();
    const x = pending.rect.left - to.left;
    const y = pending.rect.top - to.top;
    if (Math.abs(x) + Math.abs(y) < 1) return;
    snap.current = button.animate([{ translate: `${x}px ${y}px` }, { translate: "0px 0px" }], {
      duration: ATLAS_MOTION.coachLayout,
      easing: `cubic-bezier(${ATLAS_MOTION.ease.join(",")})`,
    });
    return () => snap.current?.cancel();
  }, [launcher, position]);

  function place(next: Position) {
    setPosition(next);
    try {
      localStorage.setItem(positionKey, JSON.stringify(next));
    } catch {
      // Keep the positioning for this session.
    }
  }

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    const shell = dock.current;
    if (!event.isPrimary || event.button !== 0 || !shell) return;
    suppressClick.current = false;
    snap.current?.cancel();
    gesture.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      rect: event.currentTarget.getBoundingClientRect(),
      bounds: shell.getBoundingClientRect(),
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    const shell = dock.current;
    if (drag?.id !== event.pointerId || !shell) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
    if (!drag.moved) {
      drag.moved = true;
      event.currentTarget.dataset.dragging = "true";
    }
    const { x, y } = dragDelta(drag, drag.bounds, event.clientX, event.clientY);
    event.currentTarget.style.translate = `${x}px ${y}px`;
  }

  function finish(event: PointerEvent<HTMLButtonElement>, drop: boolean) {
    const drag = gesture.current;
    if (drag?.id !== event.pointerId) return;
    gesture.current = null;
    const button = event.currentTarget;
    const shell = dock.current;
    delete button.dataset.dragging;
    if (!drag.moved) return;
    suppressClick.current = true;
    if (!drop || !shell) {
      button.style.removeProperty("translate");
      return;
    }
    const bounds = shell.getBoundingClientRect();
    const { x, y } = dragDelta(drag, bounds, event.clientX, event.clientY);
    button.style.translate = `${x}px ${y}px`;
    const from = button.getBoundingClientRect();
    const visualTop = window.visualViewport?.offsetTop ?? 0;
    const next: Position = {
      edge: from.left + from.width / 2 < bounds.left + bounds.width / 2 ? "left" : "right",
      offset:
        bounds.bottom - from.bottom < 1
          ? 1
          : limit((from.top - bounds.top + visualTop) / stableTravel(shell), 0, 1),
    };
    snapFrom.current = { rect: from, position: next };
    place(next);
  }

  function consumeDragClick(event: MouseEvent<HTMLButtonElement>) {
    const pointer = event.nativeEvent as MouseEvent["nativeEvent"] & { pointerType?: string };
    const dragged = suppressClick.current && (event.detail !== 0 || !!pointer.pointerType);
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
    const shell = dock.current;
    if (!shell) return;
    const bounds = shell.getBoundingClientRect();
    const bubble = event.currentTarget.getBoundingClientRect();
    const top = bubble.top + (key === "ArrowUp" ? -32 : 32);
    const offset =
      top + bubble.height >= bounds.bottom
        ? 1
        : limit(
            (top - bounds.top + (window.visualViewport?.offsetTop ?? 0)) / stableTravel(shell),
            0,
            1,
          );
    place({ ...position, offset });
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
