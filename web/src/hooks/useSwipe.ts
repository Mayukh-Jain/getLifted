import { useRef, type TouchEvent } from "react";

/** Horizontal gestures supplement buttons. Leave scrolling and pinching to the browser. */
export function useSwipe(move: (direction: 1 | -1) => void) {
  const start = useRef<{x:number;y:number}>();
  return {
    onTouchStart(event:TouchEvent) {
      const touch = event.touches[0];
      start.current = event.touches.length === 1 && touch
        ? {x:touch.clientX,y:touch.clientY} : undefined;
    },
    onTouchEnd(event:TouchEvent) {
      const origin = start.current;
      start.current = undefined;
      const touch = event.changedTouches[0];
      if (!touch || !origin || event.touches.length) return;
      const dx = touch.clientX-origin.x;
      if (Math.abs(dx)>54 && Math.abs(dx)>2*Math.abs(touch.clientY-origin.y)) move(dx<0 ? 1 : -1);
    },
  };
}
