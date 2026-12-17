const bytes=(value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const encode=(value:Uint8Array)=>btoa(Array.from(value,x=>String.fromCharCode(x)).join(""));
async function derive(secret:string,salt:Uint8Array<ArrayBuffer>){
  const password=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations:600000},password,
    {name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function seal(file:File,secret:string){
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,800/Math.max(bitmap.width,bitmap.height));
  canvas.width=bitmap.width*scale;canvas.height=bitmap.height*scale;
  canvas.getContext("2d")!.drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await derive(secret,salt);
  const data=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(canvas.toDataURL("image/jpeg",.78)));
  return [encode(salt),encode(iv),encode(new Uint8Array(data))].join(".");
}
export async function unlock(value:string,secret:string){
  const [salt,iv,data]=value.split(".").map(bytes);
  if(!salt||!iv||!data)throw new Error("Invalid image");
  const key=await derive(secret,salt);
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv},key,data));
}
