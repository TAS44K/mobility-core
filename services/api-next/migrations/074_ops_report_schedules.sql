-- The source report and timezone each have one supported implementation.
CREATE FUNCTION app.next_ops_report_run(cadence text, delivery_time time, since timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE STRICT AS $$
  WITH local_day AS (SELECT (since AT TIME ZONE 'Africa/Accra')::date AS d),
  this_period AS (SELECT CASE cadence WHEN 'daily' THEN d WHEN 'weekly' THEN
    date_trunc('week',d::timestamp)::date WHEN 'monthly' THEN date_trunc('month',d::timestamp)::date END AS d FROM local_day),
  candidate AS (SELECT d+delivery_time AS t FROM this_period)
  SELECT (CASE WHEN t AT TIME ZONE 'Africa/Accra' > since THEN t ELSE t+
    CASE cadence WHEN 'daily' THEN interval '1 day' WHEN 'weekly' THEN interval '1 week'
      WHEN 'monthly' THEN interval '1 month' END END) AT TIME ZONE 'Africa/Accra' FROM candidate
$$;
CREATE TABLE app.ops_report_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES app.users(id),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  report text NOT NULL CHECK (report='network_performance'), format text NOT NULL CHECK (format='csv'),
  frequency text NOT NULL CHECK (frequency IN ('daily','weekly','monthly')),
  local_time time NOT NULL CHECK (local_time < time '24:00' AND extract(second FROM local_time)=0),
  timezone text NOT NULL CHECK (timezone='Africa/Accra'),
  next_run_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ops_report_schedules_owner ON app.ops_report_schedules(owner_id,created_at,id);
CREATE INDEX ops_report_schedules_due ON app.ops_report_schedules(next_run_at,id);
CREATE TABLE app.ops_report_recipients (
  schedule_id uuid NOT NULL REFERENCES app.ops_report_schedules(id), user_id uuid NOT NULL REFERENCES app.users(id),
  PRIMARY KEY(schedule_id,user_id)
);
CREATE TABLE app.ops_report_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), schedule_id uuid NOT NULL REFERENCES app.ops_report_schedules(id),
  due_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL CHECK (status IN ('queued','no_eligible_recipients','owner_ineligible')),
  UNIQUE(schedule_id,due_at)
);
CREATE INDEX ops_report_run_page ON app.ops_report_runs(schedule_id,created_at,id);
CREATE TABLE app.ops_report_run_recipients (
  run_id uuid NOT NULL REFERENCES app.ops_report_runs(id), user_id uuid NOT NULL REFERENCES app.users(id),
  PRIMARY KEY(run_id,user_id)
);

ALTER TABLE app.transport_commands DROP CONSTRAINT transport_commands_operation_check;
ALTER TABLE app.transport_commands ADD CONSTRAINT transport_commands_operation_check CHECK
  (operation IN ('createSchedule','createTrip','assignTrip','rescheduleTrip','cancelTrip',
   'startTrip','completeTrip','recordArrival','createRoute','updateRoute','createStop',
   'updateStop','createPattern','createPatternVersion','publishPatternVersion',
   'createVehicle','updateVehicle','reportIncident','decideIncident',
   'createDriverRequest','withdrawDriverRequest','decideDriverRequest',
   'recordPosition','createTraceHold','releaseTraceHold','runRouteLearning','runGpsRetention',
   'startOpsConversation','sendOpsMessage','readOpsMessages','saveRouteDraftCheckpoint',
   'updateOpsFleetCompany','setOpsFleetAccess','createOpsSupportCase','claimOpsSupportCase',
   'escalateOpsSupportCase','reviewOpsSupportEscalation','closeOpsSupportCase',
   'requestOpsSupportHandoff','decideOpsSupportHandoff','recordOpsSupportCall','reopenOpsSupportCase','requestOpsSupportReopenReview','decideOpsSupportReopenReview','createOpsReportSchedule'));

CREATE TRIGGER immutable_report_run BEFORE UPDATE OR DELETE ON app.ops_report_runs FOR EACH ROW EXECUTE FUNCTION app.append_only();
CREATE TRIGGER immutable_report_run_recipient BEFORE UPDATE OR DELETE ON app.ops_report_run_recipients FOR EACH ROW EXECUTE FUNCTION app.append_only();
