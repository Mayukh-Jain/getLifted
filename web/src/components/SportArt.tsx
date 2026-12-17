const ink = "#1b1433";
const lime = "#d6f74a";
const sky = "#a8e4ff";
const coral = "#ff9b82";

function Equipment({kind}:{kind:string}) {
  switch(kind) {
    case "push": case "strength": case "dumbbells":
      return <image href="/iron.svg" width="200" height="200"/>;
    case "rest": case "fit": case "home":
      return <image href="/whistle.svg" width="200" height="200"/>;
    case "full":
      return <>
        <g transform="translate(15 8) scale(.65)"><Equipment kind="lower"/></g>
        <g transform="translate(45 55) scale(.78)"><Equipment kind="upper"/></g>
      </>;
    case "upper":
      return <g transform="rotate(-28 100 100)">
        <rect x="5" y="89" width="190" height="22" rx="6" fill={sky}/>
        {[-1,1].map(side => <g key={side} transform={`translate(100 100) scale(${side} 1)`}>
          <rect x="41" y="-10" width="36" height="20" fill={ink}/>
          <rect x="31" y="-61" width="24" height="122" rx="8" fill={lime}/>
          <rect x="55" y="-49" width="20" height="98" rx="6" fill={coral}/>
          <rect x="75" y="-29" width="12" height="58" rx="4" fill={lime}/>
          <path d="M38-51v24m24-13v20" stroke="#fff"/>
          <path d="M35 51h16m7-11h14M7-6v12m9-12v12" strokeWidth="3"/>
        </g>)}
      </g>;
    case "legs": case "full_gym": case "pull":
      return <g transform="rotate(-9 100 100)">
        <path d="M28 177V38H49V177M146 177V38h21V177" fill={sky}/>
        <path d="M14 184h51v-14H14zm120 0h51v-14h-51zM14 30h172v16H14z" fill={lime}/>
        {kind === "pull" ? [60,136].map(x => <g key={x}>
          <path d={`M${x} 32v72`} strokeWidth="10"/>
          <circle cx={x} cy="124" r="27" fill={coral}/><circle cx={x} cy="124" r="15" fill="#7450f9"/>
        </g>) : <>
          <path d="M6 93H194" strokeWidth="14"/><path d="M6 93H194" stroke="white"/>
          {[22,44,154,176].map(x => <rect key={x} x={x-9} y="56" width="18" height="74" rx="6" fill={coral}/>)}
        </>}
      </g>;
    case "won":
      return <g transform="rotate(8 100 100)">
        <path d="M55 45H14q0 69 62 61m69-61h41q0 69-62 61" fill="none" stroke={lime} strokeWidth="13"/>
        <path fill={lime} d="M45 29h110q0 89-45 100v25h31v22H59v-22h31v-25Q45 118 45 29Z"/>
        <path d="M100 48l8 17 20 3-15 14 4 20-17-10-17 10 4-20-15-14 20-3Z" fill={coral}/>
        <path d="M62 45q0 33 7 40" stroke="white"/>
      </g>;
    case "meal":
      return <g transform="rotate(-12 100 100)">
        <circle cx="100" cy="100" r="85" fill={sky}/><circle cx="100" cy="100" r="68" fill="#fff"/>
        <path d="M53 116C12 70 93 14 116 65s70 44 16 81-61-10-79-30" fill="#fff4d8"/>
        <circle cx="94" cy="97" r="28" fill={coral}/><path d="M78 93q3-11 14-12" stroke="white"/>
        <path d="M129 132q-27-68 34-75 15 50-34 75Z" fill={lime}/><path d="M130 128l20-46"/>
      </g>;
    default:
      return <g transform="rotate(-15 100 100)">
        <path d="M53 98Q10 11 99 11t48 87l-19-12q35-53-28-53T73 86Z" fill={sky}/>
        <path d="M55 179C-5 111 57 76 99 76s103 33 48 103Z" fill={coral}/>
        <path d="M41 139q-2-26 24-38" stroke="white" strokeWidth="8"/>
        <circle cx="103" cy="130" r="33" fill={lime}/>
        <path d="M84 139l16-22 6 23 16-22" fill="none" strokeWidth="7"/>
      </g>;
  }
}

export function SportArt({kind, className=""}:{kind:string;className?:string}) {
  return <svg className={`sport-art ${className}`} aria-hidden="true" viewBox="0 0 200 200" fill="none">
    <g className="equipment" stroke={ink} strokeWidth="4.5" strokeLinejoin="round" strokeLinecap="round">
      <Equipment kind={kind}/>
    </g>
    <path className="spark" fill="white" d="M32 9q2 17 16 18-14 1-16 18-1-17-16-18 15-1 16-18M169 143q2 15 14 16-12 2-14 16-1-14-14-16 13-1 14-16"/>
  </svg>;
}
