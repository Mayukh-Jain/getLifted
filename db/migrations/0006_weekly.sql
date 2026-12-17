CREATE TABLE weekly_reports (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    week_start date NOT NULL,
    protein_goal numeric NOT NULL,
    days_logged integer NOT NULL,
    days_hit integer NOT NULL,
    volume numeric NOT NULL,
    sessions integer NOT NULL,
    planned integer NOT NULL,
    PRIMARY KEY (user_id,week_start)
);
ALTER TABLE weekly_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY weekly_owner_read ON weekly_reports FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY weekly_owner_delete ON weekly_reports FOR DELETE TO authenticated USING (auth.uid() = user_id);
GRANT SELECT, DELETE ON weekly_reports TO authenticated;
