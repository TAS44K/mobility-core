-- Null preserves unavailable observations on historical cases and new episodes.
ALTER TABLE app.support_cases ADD COLUMN next_reply text
  CHECK (next_reply IN ('participant','staff','none') AND (next_reply IS NULL OR closed_at IS NULL));

ALTER TABLE app.support_case_events DROP CONSTRAINT support_case_events_action_check;
ALTER TABLE app.support_case_events ADD CONSTRAINT support_case_events_action_check CHECK
  (action IN ('created','claimed','escalated','reviewed','closed','handoff_requested','handoff_accepted','handoff_declined','call_recorded','reopened','reopen_review_requested','reopen_review_declined','reply_participant','reply_staff','reply_none'));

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
   'requestOpsSupportHandoff','decideOpsSupportHandoff','recordOpsSupportCall','reopenOpsSupportCase','requestOpsSupportReopenReview','decideOpsSupportReopenReview','createOpsReportSchedule','retryOpsReportRecipient','retryOpsReportDeliveries','createOpsAccessReview','decideOpsAccessReview','recordOpsSupportReplyTurn'));
