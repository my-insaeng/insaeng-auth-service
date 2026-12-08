-- squawk-ignore-file prefer-bigint-over-int
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS "deviceCode" (
    id text,
    "deviceCode" text NOT NULL,
    "userCode" text NOT NULL,
    "userId" text,
    "expiresAt" timestamptz NOT NULL,
    status text NOT NULL,
    "lastPolledAt" timestamptz,
    "pollingInterval" integer,
    "clientId" text,
    scope text,
    resources jsonb,
    "oauthClientId" text,
    CONSTRAINT "deviceCode_pkey" PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS "deviceCode_deviceCode_uidx" ON "deviceCode" ("deviceCode");

CREATE UNIQUE INDEX IF NOT EXISTS "deviceCode_userCode_uidx" ON "deviceCode" ("userCode");
