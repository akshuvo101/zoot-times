-- pgbench workload: run two concurrent requests against one active product
-- whose stock has been set to 1 in an isolated test database.
-- Pass -D product_id=<UUID> to pgbench and connect as the server-only
-- checkout login role. One request should succeed; the other should fail
-- with insufficient stock. Verify exactly one order item and stock = 0.

select checkout_private.create_bkash_checkout_order(
  jsonb_build_array(
    jsonb_build_object('product_id', :'product_id'::uuid, 'quantity', 1)
  ),
  'Concurrency Test',
  null,
  '+880 1234 567890',
  '{"line1":"Concurrency Test","city":"Dhaka"}'::jsonb,
  gen_random_uuid()
);
