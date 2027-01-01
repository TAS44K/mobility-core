-- One "your bus is close" alert per booked ride and device, sent by the
-- existing push worker. No new table, scheduler, credential or endpoint.
ALTER TABLE app.push_deliveries
  ADD COLUMN bus_near_reservation_id uuid REFERENCES app.reservations(id) ON DELETE RESTRICT;
ALTER TABLE app.push_deliveries DROP CONSTRAINT push_delivery_source;
ALTER TABLE app.push_deliveries ADD CONSTRAINT push_delivery_source CHECK
  ((reservation_id IS NOT NULL)::integer+(trip_event_id IS NOT NULL)::integer
    +(rider_notification_id IS NOT NULL)::integer+(bus_near_reservation_id IS NOT NULL)::integer=1);
CREATE UNIQUE INDEX one_bus_near_delivery ON app.push_deliveries(bus_near_reservation_id,device_id)
  WHERE bus_near_reservation_id IS NOT NULL;
COMMENT ON COLUMN app.push_deliveries.bus_near_reservation_id IS
  'Booked ride whose bus is close to its pickup. Stores and sends no stop, route, position or arrival time. Booking, coverage and a recent bus position are checked before each attempt.';
