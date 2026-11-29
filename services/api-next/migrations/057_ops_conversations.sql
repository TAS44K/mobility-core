-- Organization-internal conversations. A read cursor is scoped to one member and thread.
CREATE TABLE app.ops_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject text CHECK (length(subject) BETWEEN 1 AND 120),
  direct_key text UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((direct_key IS NULL) = (subject IS NOT NULL))
);
CREATE TABLE app.ops_conversation_members (
  conversation_id uuid NOT NULL REFERENCES app.ops_conversations(id),
  user_id uuid NOT NULL REFERENCES app.users(id),
  last_read_seq bigint NOT NULL DEFAULT 0,
  PRIMARY KEY(conversation_id,user_id)
);
CREATE INDEX ops_conversation_members_directory ON app.ops_conversation_members(user_id,conversation_id);
CREATE TABLE app.ops_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  conversation_id uuid NOT NULL REFERENCES app.ops_conversations(id),
  author_id uuid NOT NULL,
  body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(conversation_id,author_id) REFERENCES app.ops_conversation_members(conversation_id,user_id)
);
CREATE INDEX ops_message_history ON app.ops_messages(conversation_id,created_at DESC,id DESC);
CREATE INDEX ops_message_unread ON app.ops_messages(conversation_id,sequence_number);


ALTER TABLE app.transport_commands DROP CONSTRAINT transport_commands_operation_check;
ALTER TABLE app.transport_commands ADD CONSTRAINT transport_commands_operation_check CHECK
  (operation IN ('createSchedule','createTrip','assignTrip','rescheduleTrip','cancelTrip',
   'startTrip','completeTrip','recordArrival','createRoute','updateRoute','createStop',
   'updateStop','createPattern','createPatternVersion','publishPatternVersion',
   'createVehicle','updateVehicle','reportIncident','decideIncident',
   'createDriverRequest','withdrawDriverRequest','decideDriverRequest',
   'recordPosition','createTraceHold','releaseTraceHold',
   'runRouteLearning','runGpsRetention','startOpsConversation','sendOpsMessage','readOpsMessages'));
