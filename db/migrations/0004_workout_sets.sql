-- Fail if duplicate records require reconciliation. Never discard existing logs.
CREATE UNIQUE INDEX ux_workout_log_set ON workout_logs (user_id, plan_exercise_id, date, set_no);
