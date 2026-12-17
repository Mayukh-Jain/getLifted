import { useEffect, useRef } from "react";
import { animate, useReducedMotion } from "framer-motion";

export function Metric({value}:{value:number}) {
  const previous = useRef(value);
  const ref = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const element = ref.current;
    const start = previous.current;
    previous.current = value;
    if (!element || reduced || start === value) return;
    const playback = animate(start,value,{
      duration:.45,ease:"easeOut",
      onUpdate: n => {element.textContent = String(Math.round(n));},
    });
    return () => playback.stop();
  },[value,reduced]);
  return <span ref={ref} className="metric">{value}</span>;
}
