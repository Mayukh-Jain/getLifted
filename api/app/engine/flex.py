"""Pure, opt-in changes to prescriptions. No generated exercise IDs from clients."""
from dataclasses import replace
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field
from app.engine.plan import (ExerciseRecord, PlanExercise, ProfileInput, _is_exercise_allowed,
    _normalize_equipment_tag, _norm_token, swap_exercise)


class FlexRequest(BaseModel):
    day_id: UUID
    action: Literal["short", "home", "occupied", "move", "recover", "template"]
    equipment: str = ""
    template: list[UUID] = Field(default_factory=list, max_length=12)
    apply: bool = False


class Target(BaseModel):
    kg: float
    reps: int
    reason: str


def allowed_catalog(profile: ProfileInput, catalog: list[ExerciseRecord]) -> list[ExerciseRecord]:
    gear = frozenset(_normalize_equipment_tag(x) for x in profile.equipment)
    injuries = frozenset(_norm_token(x) for x in profile.injuries)
    return [x for x in catalog if _is_exercise_allowed(x, gear, injuries)]


def adjust(items: list[PlanExercise], profile: ProfileInput, catalog: list[ExerciseRecord],
           request: FlexRequest) -> list[PlanExercise]:
    options = allowed_catalog(profile, catalog)
    if request.action == "recover":
        return []
    if request.action == "template":
        by_id = {UUID(x.id): x for x in options}
        if not request.template or len(set(request.template))!=len(request.template) or not all(key in by_id for key in request.template):
            raise ValueError("Template conflicts with your equipment or injury settings.")
        return [replace(items[i % len(items)], exercise=by_id[key]) for i,key in enumerate(request.template)]
    if request.action == "short":
        budget = 1200
        result: list[PlanExercise] = []
        for item in items:
            sets = min(item.sets, 2)
            cost = 60 + 45*sets + (sets-1)*item.rest_s
            if cost <= budget:
                result.append(replace(item, sets=sets))
                budget -= cost
        if not result:
            raise ValueError("No exercises fit this time limit.")
        return result
    if request.action == "move":
        return items
    gear = [x for x in profile.equipment if
            (_normalize_equipment_tag(x) == "bodyweight" if request.action == "home"
             else _normalize_equipment_tag(x) != _normalize_equipment_tag(request.equipment))]
    narrowed = replace(profile, equipment=gear)
    available = allowed_catalog(narrowed, options)
    available_ids = {x.id for x in available}
    used = {item.exercise.id for item in items if item.exercise.id in available_ids}
    result = []
    for item in items:
        if item.exercise.id in available_ids:
            result.append(item)
            continue
        try:
            sub = swap_exercise(item, narrowed, [x for x in available if x.id not in used])
        except ValueError:
            continue
        used.add(sub.id)
        result.append(replace(item, exercise=sub))
    if not result:
        raise ValueError("No compatible alternatives. Try another adjustment.")
    return result


def progression(sessions: list[list[tuple[float,int]]], sets: int, low: int, high: int,
                difficulty: str) -> Target | None:
    """Sessions newest first. Require evidence from every prescribed working set."""
    if not sessions or not sessions[0]:
        return None
    last = sessions[0]
    kg, reps = min(last)
    if difficulty == "hard" or (len(sessions)>=2 and all(len(s)>=sets and
            min(r for _,r in s)<low for s in sessions[:2])):
        return Target(kg=round(kg*.9,2), reps=low, reason="Deload · hard effort or repeated missed reps")
    if len(sessions)>=2 and all(len(s)>=sets and all(w>=kg and r>=high for w,r in s[:sets])
                               for s in sessions[:2]) and kg:
        return Target(kg=min(1000,kg+2.5), reps=low, reason="All prescribed sets reached the top twice")
    if len(sessions)>=3 and all(s==last for s in sessions[:3]):
        return Target(kg=kg, reps=min(high,reps+1), reason="Plateau · three identical sessions")
    return Target(kg=kg, reps=max(low,min(high,reps + int(len(last)>=sets))),
                  reason="Build reps within your prescribed range")
