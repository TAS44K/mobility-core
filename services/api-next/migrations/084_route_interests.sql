-- A rider can express demand before any route, pattern or departure exists.
CREATE TABLE app.route_interests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.users(id),
  key_hash text NOT NULL,
  UNIQUE(user_id,key_hash),
  preferences jsonb NOT NULL CHECK (jsonb_typeof(preferences) = 'object'),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','withdrawn','offered')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz,
  CHECK ((state='pending') = (resolved_at IS NULL))
);
CREATE UNIQUE INDEX route_interest_one_per_corridor ON app.route_interests
  (user_id, lower(preferences->>'origin'), lower(preferences->>'destination'))
  WHERE state='pending';
CREATE INDEX pending_interests ON app.route_interests(created_at DESC,id DESC)
  WHERE state='pending';

CREATE FUNCTION app.erase_route_interests() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.route_interests SET preferences='{}'::jsonb, state='withdrawn',
    resolved_at=coalesce(resolved_at,clock_timestamp()) WHERE user_id=NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER erase_route_interests AFTER UPDATE OF deleted_at ON app.users FOR EACH ROW
  WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION app.erase_route_interests();
