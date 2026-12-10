ALTER TABLE app.ops_access_reviews DROP CONSTRAINT ops_access_reviews_scope_check;
ALTER TABLE app.ops_access_reviews ADD CONSTRAINT ops_access_reviews_scope_check
  CHECK (scope IN ('export_payment_summaries', 'edit_route_drafts', 'publish_routes'));
ALTER TABLE app.ops_access_grants DROP CONSTRAINT ops_access_grants_scope_check;
ALTER TABLE app.ops_access_grants ADD CONSTRAINT ops_access_grants_scope_check
  CHECK (scope IN ('export_payment_summaries', 'edit_route_drafts', 'publish_routes'));
