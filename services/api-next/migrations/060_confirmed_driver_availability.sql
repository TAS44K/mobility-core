-- The current dispatcher-confirmed availability window. A missing window is unknown.
ALTER TABLE app.drivers
  ADD COLUMN available_from timestamptz,
  ADD COLUMN available_until timestamptz,
  ADD CONSTRAINT valid_availability_window CHECK (
    (available_from IS NULL AND available_until IS NULL) OR
    (available_from IS NOT NULL AND available_until IS NOT NULL AND
     isfinite(available_from) AND isfinite(available_until) AND available_until > available_from)
  );
