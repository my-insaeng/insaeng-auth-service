SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Never deployed: the device flow is removed until the web UI ships.
-- squawk-ignore ban-drop-table
DROP TABLE IF EXISTS "deviceCode" CASCADE;
