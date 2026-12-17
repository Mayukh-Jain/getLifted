import { useState } from "react";
import { useReducedMotion } from "framer-motion";
import { SportArt } from "./SportArt";

function BenchPress({moving,dumbbell}:{moving:boolean;dumbbell:boolean}) {
  return <svg viewBox="0 0 260 146" aria-hidden="true" fill="none" stroke="#1b1433" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="130" cy="137" rx="116" ry="5" fill="#3619aa" opacity=".12" stroke="none"/>
    <path d="M48 135v-28h104v28M36 135h24m80 0h24" strokeWidth="8"/>
    <rect x="27" y="96" width="145" height="13" rx="6" fill="#5b3df5"/>
    <path d="M134 85l47 2 15 41" strokeWidth="19"/>
    <path d="M140 84l39 2 13 34" stroke="#ff9b82" strokeWidth="10"/>
    <path d="M196 125l22 5v5h-30v-10Z" fill="#d6f74a"/>
    <path d="M72 82Q105 62 135 81l20-3v18H67Z" fill="#5b3df5"/>
    <circle cx="52" cy="83" r="13" fill="#ff9b82"/>
    <path d="M39 80q-4 19 18 14l-6-8-5-9Z" fill="#1b1433"/>
    {[18,10].map(width => <path key={width} d="M79 83L82 54L85 25" strokeWidth={width} stroke={width===10?"#ff9b82":"#1b1433"}>
      {moving && <animate attributeName="d" values="M79 83L82 54L85 25;M79 83L106 91L105 62;M79 83L82 54L85 25" dur="2.4s" repeatCount="2" calcMode="spline" keySplines=".4 0 .6 1;.4 0 .6 1"/>}
    </path>)}
    <g transform="translate(85 25)">
      {moving && <animateTransform attributeName="transform" type="translate" values="85 25;105 62;85 25" dur="2.4s" repeatCount="2" calcMode="spline" keySplines=".4 0 .6 1;.4 0 .6 1"/>}
      <circle r={dumbbell ? 12 : 19} fill="#d6f74a"/><circle r="6" fill="white"/>
    </g>
  </svg>;
}

function Squat({moving,bar,goblet}:{moving:boolean;bar:boolean;goblet:boolean}) {
  // Rotate each segment about its parent joint, keeping the feet planted.
  function bend(from:number,to:number) {
    return moving && <animateTransform attributeName="transform" type="rotate"
      values={from+";"+to+";"+from} dur="2.6s" repeatCount="2"
      calcMode="spline" keySplines=".42 0 .58 1;.42 0 .58 1"/>;
  }
  return <svg viewBox="0 0 260 160" aria-hidden="true" fill="none" stroke="#1b1433" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="130" cy="151" rx="72" ry="5" fill="#3619aa" opacity=".12" stroke="none"/>
    <path d="M120 148v-11h16l18 6v5Z" fill="#d6f74a"/>
    <g transform="translate(128 137)">
      <g transform="rotate(3)">{bend(3,27)}
        <path d="M0 0v-37" strokeWidth="17"/><path d="M0 -5v-32" stroke="#ff9b82" strokeWidth="9"/>
        <g transform="translate(0 -37)">
          <g transform="rotate(-8)">{bend(-8,-113)}
            <path d="M0 0v-38" strokeWidth="21"/>
            <g transform="translate(0 -38)">
              <g transform="rotate(9)">{bend(9,117)}
                <rect x="-12" y="-43" width="26" height="46" rx="10" fill="#5b3df5"/>
                <circle cx="4" cy="-55" r="12" fill="#ff9b82"/>
                <path d="M-8 -51q-8-22 20-14L2-60Z" fill="#1b1433"/>
                {[14,7].map(width=><path key={width} d={bar?"M0 -36l-10 19 8-20":goblet?"M0 -36l19 16 4-19":"M0 -36l40 4"} strokeWidth={width} stroke={width===14?"#1b1433":"#ff9b82"}/>)}
                {(bar || goblet) && <circle cx={bar?-4:23} cy="-39" r={bar?17:10} fill="#d6f74a"/>}
              </g>
            </g>
          </g>
        </g>
      </g>
    </g>
  </svg>;
}

function UpperBody({moving,name}:{moving:boolean;name:string}){
  const raise=/lateral raise/i.test(name);
  const press=/press/i.test(name);
  const curl=/curl/i.test(name);
  const pull=/pull.?down/i.test(name);
  const angle=raise?-85:press? -70:pull?70:0;
  const elbow=curl?-128:raise?0:press?70:pull?-70:85;
  const initial=press?-100:pull?-170:-5;
  const forearm=press?-75:pull?-5:curl?-10:raise?-5:-90;
  function joint(start:number,delta:number){
    return moving && <animateTransform attributeName="transform" type="rotate"
      values={start+";"+(start+delta)+";"+start} dur="2.6s" repeatCount="2" calcMode="spline" keySplines=".42 0 .58 1;.42 0 .58 1"/>;
  }
  return <svg viewBox="0 0 280 185" fill="none" stroke="#1b1433" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M127 128l-8 50m34-50 8 50" strokeWidth="20"/>
    <path d="M114 72Q140 59 166 72L157 139H123Z" fill="#5b3df5"/>
    <circle cx="140" cy="49" r="16" fill="#ff9b82"/>
    <path d="M124 48q3-26 32-9v7l-21-4Z" fill="#1b1433"/>
    {[1,-1].map(side=><g key={side} transform={"translate("+(140+side*25)+" 76) scale("+side+" 1)"}>
      <g transform={"rotate("+initial+")"}>{joint(initial,angle)}
        <path d="M0 0v31" strokeWidth="18"/><path d="M0 0v31" stroke="#ff9b82" strokeWidth="9"/>
        <g transform="translate(0 31)">
          <g transform={"rotate("+forearm+")"}>{joint(forearm,elbow)}
            <path d="M0 0v29" strokeWidth="16"/><path d="M0 0v29" stroke="#ff9b82" strokeWidth="8"/>
            <rect x="-12" y="23" width="24" height="11" rx="4" fill="#d6f74a"/>
          </g>
        </g>
      </g>
    </g>)}
  </svg>;
}

function Guide({text,kind}:{text:string;kind:string}){
  const parts=text.split(/\n|\.\s+/).map(x=>x.trim()).filter(Boolean);
  const [step,select]=useState(0);
  return <>
    <SportArt key={step} kind={kind}/>
    {parts.length>0 && <div className="step-cue">
      <p aria-live="polite" key={step}>{step+1} / {parts.length} · {parts[step]}</p>
      {parts.length>1 && <button onClick={()=>select((step+1)%parts.length)}>{step+1===parts.length?"Replay steps":"Next step →"}</button>}
    </div>}
  </>;
}

export function ExerciseDemo({name, kind,instructions=""}:{name:string;kind:string;instructions?:string}) {
  const [play,setPlay] = useState(0);
  const reduced = useReducedMotion();
  const bench = /^(flat )?(barbell |dumbbell )?bench press( - medium grip)?$/i.test(name);
  const squat = /^(barbell back |bodyweight |goblet |back )?squat$/i.test(name);
  const upper=/^(standing )?(dumbbell )?(shoulder press|lateral raise|biceps? curl|curl)$|^lat pulldown$|^cable triceps pushdown$/i.test(name);
  const moving = !reduced || play>0;
  return <div className="demo-stage">
    {upper?<UpperBody key={play} moving={moving} name={name}/> : bench ? <BenchPress key={play} moving={moving} dumbbell={/dumbbell/i.test(name)}/> :
      squat ? <Squat key={play} moving={moving} bar={/back/i.test(name)} goblet={/goblet/i.test(name)}/> : <Guide key={name} text={instructions} kind={kind}/>}
    {(bench || squat || upper) && <button onClick={() => setPlay(n=>n+1)}>↻ {reduced && !play ? "Play" : "Replay"}</button>}
  </div>;
}
