import {useSyncExternalStore} from "react";
import {useAuth} from "../lib/authContext";

function subscribe(change:()=>void) {
  window.addEventListener("storage",change);
  window.addEventListener("lifted-change",change);
  return ()=>{window.removeEventListener("storage",change);window.removeEventListener("lifted-change",change);};
}
export function deviceKey(uid:string,name:string){return "getLifted:"+uid+":"+name;}
export function writeDevice(key:string,value:unknown){
  localStorage.setItem(key,JSON.stringify(value));
  window.dispatchEvent(new Event("lifted-change"));
}
export function useDevice<T>(name:string,initial:T):[T,(value:T)=>void]{
  const {user}=useAuth();
  const key=deviceKey(user?.id ?? "guest",name);
  const raw=useSyncExternalStore(subscribe,()=>localStorage.getItem(key));
  let value=initial;
  try {if(raw!==null)value=JSON.parse(raw) as T;} catch { /* Ignore damaged preferences. */ }
  return [value,(next:T)=>writeDevice(key,next)];
}
