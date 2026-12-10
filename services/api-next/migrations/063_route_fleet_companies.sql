-- A route's operating partner, a vehicle's owner and a driver's employer are independent.
ALTER TABLE app.routes ADD COLUMN fleet_operator_id uuid REFERENCES app.fleet_operators(id);
ALTER TABLE app.vehicles ADD COLUMN owner_operator_id uuid REFERENCES app.fleet_operators(id);
CREATE INDEX vehicles_owner_operator_idx ON app.vehicles(owner_operator_id)
  WHERE owner_operator_id IS NOT NULL AND archived_at IS NULL;
ALTER TABLE app.fleet_operators
  ADD COLUMN fleet_desk text CHECK (char_length(btrim(fleet_desk)) BETWEEN 1 AND 200),
  ADD COLUMN contact_phone text CHECK (char_length(btrim(contact_phone)) BETWEEN 1 AND 64),
  ADD COLUMN contact_email text CHECK (char_length(btrim(contact_email)) BETWEEN 1 AND 254),
  ADD COLUMN region text CHECK (char_length(btrim(region)) BETWEEN 1 AND 200);
