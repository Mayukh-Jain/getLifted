CREATE TABLE workout_reminders (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL CHECK (length(endpoint) <= 2048),
  zone text NOT NULL,
  minute_of_day integer NOT NULL CHECK (minute_of_day BETWEEN 0 AND 1439),
  weekdays integer[] NOT NULL,
  sent_on date
);
ALTER TABLE workout_reminders ENABLE ROW LEVEL SECURITY;
CREATE POLICY reminder_owner ON workout_reminders FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON workout_reminders TO authenticated;
