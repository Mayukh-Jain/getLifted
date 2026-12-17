import { Brand } from "./Brand";
import { motion } from "framer-motion";
import { useRef } from "react";
import { Link, NavLink } from "react-router-dom";
import { TAB_ITEMS, type TabKey } from "./tokens";

export interface TabBarProps {
  activeTab?: TabKey;
  onSelect?: (tab: TabKey) => void;
  fixed?: boolean;
  ariaLabel?: string;
}

export function TabBar({
  activeTab,
  onSelect,
  fixed = false,
  ariaLabel = "Primary navigation",
}: TabBarProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const paths = {
    home: "M3 10L12 3l9 7v11h-6v-7H9v7H3Z",
    plan: "M2 10v4m3-8v12m14-12v12m3-8v4M5 12h14",
    log: "M12 4v16M4 12h16",
    eat: "M4 3v6q4 5 8 0V3M8 3v18M20 21V3q-5 3-5 10h5",
    progress: "M4 20v-6m8 6V9m8 11V4",
  };
  const base = "flex w-full min-h-14 flex-col items-center justify-center gap-1 rounded-2xl text-xs font-bold";
  return <nav aria-label={ariaLabel} className={fixed ? "dock fixed inset-x-0 bottom-0 z-20 border-t border-ink/10 bg-white" : ""}>
    {fixed && <Link to="/" className="side-brand"><Brand/></Link>}
    <ul className="mx-auto grid max-w-2xl grid-cols-5 py-2">
      {TAB_ITEMS.map(tab => {
        const content = <><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={paths[tab.key]} /></svg>{tab.label}</>;
        return <li key={tab.key}>
          {onSelect || tab.key === "log" ?
            <button type="button" aria-haspopup={onSelect ? undefined : "dialog"} aria-current={activeTab === tab.key ? "page" : undefined}
              className={`${base} ${tab.key === "log" ? "bg-violet text-white" : activeTab === tab.key ? "bg-canvas" : ""}`}
              onClick={() => onSelect ? onSelect(tab.key) : dialog.current?.showModal()}>{content}</button> :
            <NavLink end to={tab.to} className={({isActive}) => `${base} ${isActive ? "bg-canvas text-violet" : ""}`}>{({isActive}) => <>
              {isActive && <motion.span className="nav-marker" layoutId="dock-marker" transition={{type:"spring",stiffness:400,damping:36}}/>}
              {content}</>}</NavLink>}
        </li>;
      })}
    </ul>
    {!onSelect && <dialog onClick={event => {if (event.target === dialog.current && event.clientY < event.currentTarget.getBoundingClientRect().top) dialog.current.close();}} ref={dialog} aria-label="Quick log" className="m-auto mb-0 w-full max-w-lg rounded-t-3xl bg-white p-5 text-ink backdrop:bg-ink/50">
      <motion.button aria-label="Dismiss quick log" className="grip" drag="y" dragConstraints={{top:0,bottom:0}} dragElastic={.35}
        onDragEnd={(_,info) => { if (info.offset.y > 58) dialog.current?.close(); }} onClick={() => dialog.current?.close()}/>
      <div className="flex items-center justify-between"><h2 className="text-2xl font-bold">Quick log</h2>
        <button className="p-3" onClick={() => dialog.current?.close()}>Close</button></div>
      {([["/log", "Scan a meal"], ["/log?manual=1", "Search foods"], ["/progress?weight=1", "Log bodyweight"], ["/plan", "Log workout"]] as const).map(([to,label]) =>
        <Link key={to} to={to} onClick={() => dialog.current?.close()} className="mt-2 block rounded-xl bg-canvas p-4 font-bold">{label}</Link>)}
    </dialog>}
  </nav>;
}
