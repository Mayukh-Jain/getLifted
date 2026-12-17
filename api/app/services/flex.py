from datetime import date
from uuid import UUID
from pydantic import BaseModel

from app.engine.flex import FlexRequest, Target, adjust, allowed_catalog, progression
from app.engine.plan import ExerciseRecord, PlanExercise
from app.errors import AppError
from app.repositories.workout import WorkoutRepository
from app.schemas.profile import PlanResponse
from app.services.workout_service import get_current_plan


class Preview(BaseModel):
    moves: list[str]
    plan: PlanResponse | None = None


def library(repo: WorkoutRepository, uid: UUID) -> list[ExerciseRecord]:
    profile = repo.get_user_profile_input(uid)
    return allowed_catalog(profile, repo.list_exercises()) if profile else []


def recommend(repo: WorkoutRepository, uid: UUID, item_id: UUID, before: date, effort: str) -> Target | None:
    item = repo.get_plan_exercise_for_swap(uid,item_id)
    if not item:
        raise AppError(status_code=404,code="missing",message="Exercise unavailable.")
    grouped: dict[date,dict[int,tuple[float,int]]] = {}
    for row in repo.list_workout_logs(uid,date_to=before):
        if (row.date < before and row.set_no<=item.sets and
                (str(row.exercise_id)==item.exercise.id or row.plan_exercise_id==item_id)):
            grouped.setdefault(row.date,{})[row.set_no]=(row.weight_kg,row.reps)
    sessions = [[grouped[d][n] for n in sorted(grouped[d])] for d in sorted(grouped,reverse=True)[:3]]
    return progression(sessions,item.sets,item.rep_min,item.rep_max,effort)


def flex(repo: WorkoutRepository, uid: UUID, req: FlexRequest) -> Preview:
    plan = get_current_plan(repo,uid)
    day = next((d for d in plan.days if d.id==req.day_id),None)
    profile = repo.get_user_profile_input(uid)
    if not profile or not day or not day.exercises:
        raise AppError(status_code=404,code="no_day",message="Select a training day first.")
    other = None
    if req.action=="move":
        other = next((d for d in plan.days if d.weekday==day.weekday+1),None)
        if not other:
            raise AppError(status_code=409,code="week_end",message="Tomorrow is outside this plan.")
    catalog = repo.list_exercises()
    by_id = {x.id:x for x in catalog}
    if any(str(x.exercise_id) not in by_id for x in day.exercises):
        raise AppError(status_code=409,code="catalog",message="Exercise catalog changed. Refresh the plan.")
    items = [PlanExercise(by_id[str(x.exercise_id)],x.sets,x.rep_min,x.rep_max,x.rest_s)
             for x in day.exercises]
    try:
        changed = adjust(items,profile,catalog,req)
        moves = [f"{x.exercise.name} · {x.sets} sets" for x in changed]
        if other:
            moves = ["Exchange today and tomorrow, including any scheduled workout."] + moves
        if not moves:
            moves=["Replace this workout with a rest day."]
        if req.apply:
            repo.apply_flex(uid,day.id,other.id if other else None,changed)
        return Preview(moves=moves,plan=get_current_plan(repo,uid) if req.apply else None)
    except ValueError as exc:
        raise AppError(status_code=409,code="flex_conflict",message=str(exc)) from exc
