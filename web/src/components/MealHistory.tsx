import { useSwipe } from "../hooks/useSwipe";
import { ErasePhoto } from "../components/ErasePhoto";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMeals, useDeleteMeal } from "../hooks/useMeals";
import { todayIso, addDaysIso } from "../lib/calendar";
import { Card } from "../ui";
import { Nutrition } from "./Nutrition";
import type { TargetsResponse } from "../api/client";

export function MealHistory({ targets, todayShown }: {todayShown?:boolean;targets?: TargetsResponse | null}) {
  const [date,setDate] = useState(todayIso);
  const swipe = useSwipe(delta => {
    const next = addDaysIso(date,delta);
    if (next <= todayIso()) {setDate(next);setConfirm("");}
  });
  const meals = useMeals(date);
  const remove = useDeleteMeal(date);
  const [confirm,setConfirm] = useState("");
  return <Card variant="white" className="p-5">
    <h2 className="text-2xl font-bold">Meal history</h2>
    <div className="date-browse" {...swipe}>
    <button aria-label="Previous day" onClick={() => {setConfirm(""); setDate(addDaysIso(date,-1));}}>‹</button>
    <label className="font-bold"><span className="sr-only">Log date</span>
      <input className="field" type="date" max={todayIso()} value={date} onChange={event => {
        if (event.target.value && event.target.value <= todayIso()) setDate(event.target.value);
        setConfirm("");
      }}/>
    </label>
    <button aria-label="Next day" disabled={date>=todayIso()} onClick={() => {setConfirm(""); setDate(addDaysIso(date,1));}}>›</button>
    </div>
    {meals.isPending ? <p role="status">Loading meals…</p> : meals.isError ?
      <button className="min-h-11 underline" onClick={() => void meals.refetch()}>Retry meal history</button> :
      <>
        {targets && (!todayShown || date !== todayIso()) && <div {...swipe}><Nutrition key={date} targets={targets} meals={meals.data}/></div>}
        {!meals.data.length && <p className="mt-4">No meals logged for this day.</p>}
        {meals.data.map(meal => <article data-slot={meal.slot} key={meal.id} className="mt-5 border-t border-ink/15 pt-3">
          <h3 className="font-bold capitalize">{meal.slot} · {meal.kcal} kcal</h3>
          {meal.photo_path && <ErasePhoto path={meal.photo_path}/>}
          {meal.photo_url && <img alt="" loading="lazy" className="meal-thumb" src={meal.photo_url}/>}
          <p className="break-words">{meal.description}</p>
          {meal.items.map((item,index) => <p key={index} className="text-sm">{item.servings} × {item.name} ({item.serving})</p>)}
          {!meal.id.startsWith("optimistic-") && <div className="flex flex-wrap items-center gap-4 font-bold">
            <Link className="py-3" to={`/log?date=${date}&edit=${meal.id}`}>Edit</Link>
            <Link className="py-3" to={`/log?date=${date}&repeat=${meal.id}`}>Repeat today</Link>
            {confirm === meal.id ? <>
              <button disabled={remove.isPending} className="min-h-11" onClick={() => remove.mutate(meal.id)}>Confirm deletion</button>
              <button className="min-h-11" onClick={() => setConfirm("")}>Cancel</button></> :
              <button className="min-h-11" onClick={() => setConfirm(meal.id)}>Delete</button>}
          </div>}
        </article>)}
      </>}
    {remove.isError && <p role="alert">Couldn’t delete this entry. Please retry.</p>}
    <Link className="mt-4 block rounded-full bg-violet p-3 text-center font-bold text-white" to="/log">Log a meal</Link>
  </Card>;
}
