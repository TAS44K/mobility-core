-- A fleet company is separate from the staff account operating the console.
CREATE TABLE app.fleet_operators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 200)
);
ALTER TABLE app.drivers ADD COLUMN fleet_operator_id uuid REFERENCES app.fleet_operators(id);
CREATE INDEX drivers_fleet_operator_idx ON app.drivers(fleet_operator_id)
  WHERE fleet_operator_id IS NOT NULL;
