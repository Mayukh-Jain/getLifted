"""Scheduled job. Run near the end of Sunday in the deployment time zone."""
from datetime import date, timedelta

from sqlalchemy import text

from app.config import get_settings
from app.db.session import get_engine

SNAPSHOT = text("""
WITH daily_food AS (
    SELECT user_id, date, SUM(protein_g) AS protein
    FROM meal_logs WHERE date BETWEEN :start AND :finish GROUP BY user_id,date
), volume AS (
    SELECT user_id, SUM(weight_kg * reps) AS kg
    FROM workout_logs WHERE date BETWEEN :start AND :finish GROUP BY user_id
), training AS (
    SELECT p.user_id, d.id,
        COUNT(e.id)>0 AND COUNT(w.id)=COUNT(e.id) AS complete
    FROM plans p JOIN plan_days d ON d.plan_id=p.id
    LEFT JOIN plan_exercises e ON e.plan_day_id=d.id
    LEFT JOIN workout_logs w ON w.plan_exercise_id=e.id AND w.user_id=p.user_id
        AND w.date=p.week_start+d.weekday AND w.set_no=e.sets
    WHERE p.week_start=:start AND p.status='active' AND d.kind!='rest'
    GROUP BY p.user_id,d.id
), totals AS (
    SELECT user_id, COUNT(*) AS planned, COUNT(*) FILTER (WHERE complete) AS sessions
    FROM training GROUP BY user_id
)
INSERT INTO weekly_reports(user_id,week_start,protein_goal,days_logged,days_hit,volume,sessions,planned)
SELECT t.user_id,:start,t.protein_g,COUNT(d.date),
    COUNT(*) FILTER (WHERE d.protein >= t.protein_g),COALESCE(v.kg,0),
    COALESCE(s.sessions,0),COALESCE(s.planned,0)
FROM targets t LEFT JOIN daily_food d USING(user_id)
LEFT JOIN volume v USING(user_id) LEFT JOIN totals s USING(user_id)
GROUP BY t.user_id,t.protein_g,v.kg,s.sessions,s.planned
ON CONFLICT (user_id,week_start) DO NOTHING
""")


def snapshot(sunday: date) -> None:
    if sunday.weekday()!=6:
        raise ValueError("Schedule the weekly snapshot on Sunday.")
    with get_engine(get_settings().database_url).begin() as connection:
        connection.execute(SNAPSHOT,{"start":sunday-timedelta(days=6),"finish":sunday})


if __name__=="__main__":
    snapshot(date.today())
