import { ErasePhoto } from "../components/ErasePhoto";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMeals, useDeleteMeal } from "../hooks/useMeals";
import { todayIso } from "../lib/calendar";
import { Card } from "../ui";
import { Nutrition } from "./Nutrition";
import type { TargetsResponse } from "../api/client";

export function MealHistory({ targets }: {targets?: TargetsResponse | null}) {
  const [date,setDate] = useState(todayIso);
  const meals = useMeals(date);
  const remove = useDeleteMeal(date);
  const [confirm,setConfirm] = useState("");
  return <Card variant="white" className="p-5">
    <h2 className="text-2xl font-bold">Meal history</h2>
    <label className="mt-3 block font-bold">Log date
      <input className="field" type="date" max={todayIso()} value={date} onChange={event => {
        if (event.target.value && event.target.value <= todayIso()) setDate(event.target.value);
        setConfirm("");
      }}/>
    </label>
    {meals.isPending ? <p role="status">Loading meals…</p> : meals.isError ?
      <button className="min-h-11 underline" onClick={() => void meals.refetch()}>Retry meal history</button> :
      <>
        {targets && <Nutrition targets={targets} meals={meals.data}/>}
        {!meals.data.length && <p className="mt-4">No meals logged for this day.</p>}
        {meals.data.map(meal => <article key={meal.id} className="mt-5 border-t border-ink/15 pt-3">
          <h3 className="font-bold capitalize">{meal.slot} · {meal.kcal} kcal</h3>
          {meal.photo_path && <ErasePhoto path={meal.photo_path}/>}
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
