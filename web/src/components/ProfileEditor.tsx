import { useState } from "react";
import { useProfile, useUpdateProfile } from "../hooks/useProfile";
import type { ProfileResponse, ProfileUpdateRequest } from "../api/client";
import { Button, Card } from "../ui";

const measurements = [
  ["height_cm", "Height (cm)", 100, 250, 0.1], ["weight_kg", "Weight (kg)", 30, 300, 0.1],
  ["age", "Age", 13, 100, 1], ["days_per_week", "Days per week", 2, 6, 1],
] as const;
const choices = [
  ["goal","Goal", [["fit","Stay fit"],["strength","Get stronger"],["ripped","Get ripped"]]],
  ["experience","Experience",[["beginner","Beginner"],["intermediate","Intermediate"],["advanced","Advanced"]]],
  ["sex","Sex",[["female","Female"],["male","Male"],["other","Other"]]],
  ["diet","Diet",[["veg","Vegetarian"],["egg","Vegetarian with eggs"],["any","Any"]]],
] as const;
const tags = {equipment:["bodyweight","dumbbell","barbell","machine","cable","band"], injuries:["shoulder","knee","lower back"]};

function changes(data: FormData, profile: ProfileResponse): ProfileUpdateRequest {
  const fields = new Map<string, string | number | string[]>();
  for (const [key] of measurements) {
    const value = Number(data.get(key));
    if (value !== profile[key]) fields.set(key,value);
  }
  for (const [key] of choices) {
    const value = String(data.get(key));
    if (value !== profile[key]) fields.set(key,value);
  }
  for (const key of ["equipment","injuries"] as const) {
    const values = data.getAll(key).map(String);
    if (values.length !== profile[key].length || values.some(v => !profile[key].includes(v))) fields.set(key,values);
  }
  return Object.fromEntries(fields);
}

export function ProfileEditor() {
  const {data} = useProfile();
  const profile = data?.profile;
  const update = useUpdateProfile();
  const [message, setMessage] = useState("");
  if (!profile) return null;
  return <Card variant="white" className="p-5">
    <details><summary className="min-h-11 cursor-pointer font-display text-xl font-bold">Edit fitness profile</summary>
    <form className="space-y-4" onSubmit={event => {
      event.preventDefault();
      const patch = changes(new FormData(event.currentTarget),profile);
      if (patch.equipment?.length === 0) return setMessage("Choose at least one equipment option.");
      if (!Object.keys(patch).length) return setMessage("No changes to save.");
      setMessage("");
      update.mutate(patch, {onSuccess: () => setMessage("Profile saved. Check your updated plan.")});
    }}>
      <fieldset disabled={update.isPending} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {measurements.map(([key,label,min,max,step]) => <label key={key}>{label}
          <input required className="field" type="number" name={key} defaultValue={profile[key]} min={min} max={max} step={step}/></label>)}
        {choices.map(([key,label,options]) => <label key={key}>{label}
          <select className="field" name={key} defaultValue={profile[key]}>
            {options.map(([value,title]) => <option key={value} value={value}>{title}</option>)}
          </select></label>)}
        {(["equipment","injuries"] as const).map(key => <fieldset key={key}><legend className="font-bold capitalize">{key}</legend>
          {[...new Set([...tags[key],...profile[key]])].map(value => <label key={value} className="flex min-h-11 items-center gap-2 capitalize">
            <input type="checkbox" name={key} value={value} defaultChecked={profile[key].includes(value)}/>{value}</label>)}</fieldset>)}
      </fieldset>
      <p>Saving recalculates your targets and generates a new plan. Previous logs stay in your history.</p>
      <Button type="submit" disabled={update.isPending}>{update.isPending ? "Saving…" : "Save and update plan"}</Button>
      {update.error ? <p role="alert">{update.error.message}</p> : <p role="status">{message}</p>}
    </form></details>
  </Card>;
}
