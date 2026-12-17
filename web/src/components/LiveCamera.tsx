import { useEffect, useRef, useState } from "react";

export function LiveCamera({onPhoto,disabled}:{onPhoto:(image:File)=>void; disabled:boolean}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream>();
  const [open,setOpen] = useState(false);
  const [ready,setReady] = useState(false);
  const [error,setError] = useState("");
  const [torch,setTorch] = useState(false);
  const [lit,setLit] = useState(false);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const stop = (source?:MediaStream) => source?.getTracks().forEach(track => track.stop());
    const close = () => { if (document.hidden) setOpen(false); };
    document.addEventListener("visibilitychange",close);
    void navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false}).then(source => {
      if (cancelled || !video.current) {stop(source);return;}
      stream.current = source;
      video.current.srcObject = source;
      const capabilities = source.getVideoTracks()[0]?.getCapabilities?.() as (MediaTrackCapabilities & {torch?:boolean}) | undefined;
      setTorch(!!capabilities?.torch);
    }).catch(() => {
      if (!cancelled) {setError("Camera unavailable. Choose a photo or search for food instead."); setOpen(false);}
    });
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange",close);
      stop(stream.current);
      stream.current = undefined;
    };
  },[open]);
  if (!navigator.mediaDevices?.getUserMedia) return null;
  function shoot() {
    const source = video.current;
    if (!source?.videoWidth) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1,1440/Math.max(source.videoWidth,source.videoHeight));
    canvas.width = source.videoWidth * scale;
    canvas.height = source.videoHeight * scale;
    canvas.getContext("2d")?.drawImage(source,0,0,canvas.width,canvas.height);
    setReady(false);
    canvas.toBlob(blob => {
      if (!stream.current) return;
      if (blob) onPhoto(new File([blob],"meal.jpg",{type:"image/jpeg"}));
      else setError("Couldn’t capture the photo. Try the gallery.");
      setOpen(false);
    },"image/jpeg",.9);
  }
  return <>
    {!open ? <button className="open-camera" disabled={disabled} onClick={() => {
      setError(""); setReady(false); setLit(false); setTorch(false); setOpen(true);
    }}>
        <svg aria-hidden="true" viewBox="0 0 100 80" width="82" height="66" stroke="#1b1433" strokeWidth="4" fill="none" strokeLinejoin="round">
          <g transform="rotate(-8 50 40)">
            <path fill="#1b1433" d="M13 28h20l6-11h26l7 11h20v43H13z"/>
            <path fill="#ff9b82" d="M8 22h20l6-11h26l7 11h20v43H8z"/>
            <circle cx="47" cy="43" r="17" fill="white"/><circle cx="47" cy="43" r="11" fill="#5b3df5"/>
            <path d="M15 30h11M71 30h8"/>
          </g>
          <path d="M75 11V2M83 14l9-10m-4 17h10"/>
        </svg>
        Open camera</button> : <div className="viewfinder">
      <video ref={video} autoPlay muted playsInline onCanPlay={() => setReady(true)}/>
      <p>{ready ? "Keep your meal in frame" : "Starting camera…"}</p>
      <div><button onClick={() => setOpen(false)}>Close</button>
        <button className="shutter" aria-label="Take photo" disabled={!ready} onClick={shoot}/>
        {torch && <button aria-pressed={lit} onClick={async () => {
          try {
            await stream.current?.getVideoTracks()[0]?.applyConstraints({advanced:[{torch:!lit} as MediaTrackConstraintSet]});
            setLit(!lit);
          } catch {setError("Light unavailable.");}
        }}>Light</button>}</div>
    </div>}
    {error && <p role="alert">{error}</p>}
  </>;
}
