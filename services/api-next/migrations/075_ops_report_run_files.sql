-- One immutable network CSV per generated occurrence. A historical queued run
-- without a file has unknown generation status and is never silently backfilled.
CREATE TABLE app.ops_report_run_files (
  run_id uuid PRIMARY KEY REFERENCES app.ops_report_runs(id),
  from_date date NOT NULL,
  to_date date NOT NULL CHECK (to_date = from_date + 29),
  generated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  csv_text text NOT NULL,
  generator_version smallint NOT NULL CHECK (generator_version = 1)
);
CREATE TRIGGER immutable_report_run_file BEFORE UPDATE OR DELETE ON app.ops_report_run_files
  FOR EACH ROW EXECUTE FUNCTION app.append_only();
