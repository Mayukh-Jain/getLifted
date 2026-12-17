import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {useDevice} from "../hooks/useDevice";
import {useAuth} from "../lib/authContext";
import {todayIso,todayWeekdayIndex,addDaysIso} from "../lib/calendar";
import {matchesFood,rankFuel,type Portion,type Filters} from "../lib/fuel";
import type {MealLogResponse,MealSlot,TargetsResponse} from "../api/client";

type Recipe={name:string;items:Portion[]};
type Scanner=new()=>{detect:(source:ImageBitmap)=>Promise<{rawValue:string}[]>};
export function Fuel({diet,meals,targets,filters,update}:{diet:string;meals:MealLogResponse[];targets:TargetsResponse;filters:Filters;update:(f:Filters)=>void}){
  const {api,user}=useAuth();
  const cache=useQueryClient();
  const [open,setOpen]=useState(false);
  const [index,swap]=useState(0);
  const [items,edit]=useState<Portion[]>([]);
  const [label,title]=useState("");
  const [food,pick]=useState("");
  const [amount,setAmount]=useState(1);
  const [slot,choose]=useState<MealSlot>(()=>{
    const hour=new Date().getHours();
    return hour<11?"breakfast":hour<15?"lunch":hour<18?"snack":"dinner";
  });
  const [water,drink]=useDevice("water:"+todayIso(),0);
  const [saved,save]=useDevice<Recipe[]>("recipes",[]);
  const [basket,list]=useDevice<Record<string,number>>("grocery:"+addDaysIso(todayIso(),-todayWeekdayIndex()),{});
  const [codes,link]=useDevice<Record<string,string>>("codes",{});
  const [code,barcode]=useState("");
  const [notice,set]=useState("");
  const query=useQuery({queryKey:["verified",user?.id],queryFn:()=>api.searchFoods("FDC "),enabled:open});
  const foods=(query.data??[]).filter(f=>matchesFood(f,diet,filters));
  const candidates=rankFuel(foods,meals,targets);
  const suggestion=candidates[index%candidates.length];
  const find=(id:string)=>foods.find(f=>f.food_id===id);
  const allowed=items.length>0 && items.every(x=>find(x.food_id));
  const total=(key:"kcal"|"protein_g",parts=items)=>Math.round(parts.reduce((sum,x)=>sum+(find(x.food_id)?.[key]??0)*x.servings,0));
  const log=useMutation({mutationFn:()=>api.createMeal({date:todayIso(),items,slot,confirmed:true,description:label.trim()||"Lifted Fuel"}),
    onSuccess:()=>{void cache.invalidateQueries({queryKey:["meals",user?.id]});edit([]);title("");set("Meal saved.");}});
  const selected=find(food)?food:foods[0]?.food_id||"";
  return <section className="kit">
    <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Lifted Fuel · Plan my next meal</summary>
      <p>Choose from verified 100 g food records. All filters apply to Fuel. Enter comma-separated ingredients. Check ingredients and cross-contact yourself.</p>
      <label>Exclude ingredients<input placeholder="milk, soy" value={filters.exclude} onChange={e=>update({...filters,exclude:e.target.value})}/></label>
      <label>Available ingredients<input placeholder="rice, chana" value={filters.pantry} onChange={e=>update({...filters,pantry:e.target.value})}/></label>
      <button aria-pressed={filters.budget} onClick={()=>update({...filters,budget:!filters.budget})}>Staples only · budget mode</button>
      {query.isPending?<p>Looking up foods…</p>:query.isError?<button onClick={()=>void query.refetch()}>Retry foods</button>:!foods.length?<p>No verified matches. Check filters or refresh the food seed.</p>:<>
        <label>Meal<select value={slot} onChange={e=>choose(e.target.value as MealSlot)}>{["breakfast","lunch","snack","dinner"].map(s=><option key={s}>{s}</option>)}</select></label>
        {suggestion?<><h3>Suggested {slot}</h3>
          {suggestion.map(x=><p key={x.food_id}>{find(x.food_id)?.name} · {x.servings*100} g</p>)}
          <p><strong>{total("kcal",suggestion)} kcal · {total("protein_g",suggestion)} g protein</strong></p>
          <button onClick={()=>{edit(suggestion);title("Lifted Fuel · "+slot);}}>View meal</button>
          <button disabled={candidates.length<2} onClick={()=>swap(index+1)}>Swap suggestion</button></>:<p>No combination fits remaining calories.</p>}
        <h3>Build a recipe or restaurant meal</h3>
        <select aria-label="Verified ingredient" value={selected} onChange={e=>pick(e.target.value)}>
          {foods.map(x=><option key={x.food_id} value={x.food_id}>{x.name}</option>)}</select>
        <label>Grams<input type="number" min={1} max={2000} value={amount*100} onChange={e=>setAmount(Number(e.target.value)/100)}/></label>
        <button disabled={!find(selected)||amount<=0||amount>20} onClick={()=>edit([...items.filter(i=>i.food_id!==selected),{food_id:selected,servings:amount}])}>Add ingredient</button>
        <details><summary>Scan a barcode</summary>
          <p>Link a code to a matching ingredient after checking its label. Codes stay on this device.</p>
          <input type="file" aria-label="Scan barcode photo" accept="image/*" capture="environment" onChange={async e=>{
            const Detector=(window as Window & {BarcodeDetector?:Scanner}).BarcodeDetector;
            if(!Detector){set("Barcode detection unavailable. Type the code.");return;}
            try{const bitmap=await createImageBitmap(e.target.files![0]!);
              const result=await new Detector().detect(bitmap);bitmap.close();
              if(!result[0])throw new Error();barcode(result[0].rawValue);
            }catch{set("No code found. Enter it manually.");}
          }}/>
          <input aria-label="Barcode" value={code} inputMode="numeric" onChange={e=>barcode(e.target.value)}/>
          {codes[code]?<button disabled={!find(codes[code]!)} onClick={()=>pick(codes[code]!)}>Select {find(codes[code]!)?.name??"excluded item"}</button>:
            <button disabled={!/^\d{8,14}$/.test(code)||!find(selected)} onClick={()=>link({...codes,[code]:selected})}>Link selected ingredient</button>}
        </details>
        {items.length>0 && <>
          <input aria-label="Meal or restaurant name" placeholder="Meal or restaurant name" maxLength={150} value={label} onChange={e=>title(e.target.value)}/>
          {items.map(x=><button key={x.food_id} onClick={()=>edit(items.filter(i=>i!==x))}>{find(x.food_id)?.name??"Excluded"} · {x.servings*100} g ×</button>)}
          {allowed && <><p>{total("kcal")} kcal · {total("protein_g")} g protein</p>
            <button disabled={!label.trim()} onClick={()=>save([...saved,{name:label,items}])}>Save combination</button>
            <button onClick={()=>{const next={...basket};for(const x of items){const key=find(x.food_id)!.name;next[key]=(next[key]??0)+x.servings*100;}list(next);}}>Add to weekly list</button>
            <button className="primary" disabled={log.isPending} onClick={()=>log.mutate()}>Confirm and log</button></>}
        </>}
        {saved.map((x,i)=><div key={i}><button onClick={()=>{edit(x.items);title(x.name);}}>{x.name}</button>
          <button onClick={()=>save(saved.filter((_,j)=>j!==i))}>Remove</button></div>)}
        <h3>Weekly groceries · prepared portions</h3>
        {Object.entries(basket).map(([k,g])=><button key={k} onClick={()=>{const next={...basket};delete next[k];list(next);}}>{k} · {Math.round(g)} g ✓</button>)}
        {log.isError && <p role="alert">{log.error.message}</p>}<p role="status">{notice}</p>
      </>}
    </details>
    <div className="water"><strong>Water · {water} ml</strong><button aria-label="Remove 250 ml" disabled={!water} onClick={()=>drink(water-250)}>−</button><button onClick={()=>drink(water+250)}>+250 ml</button></div>
  </section>;
}
