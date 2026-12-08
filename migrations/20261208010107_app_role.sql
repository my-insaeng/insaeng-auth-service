SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS app_role (
    app_identity text COLLATE "C",
    name text COLLATE "C",
    description text NOT NULL,
    CONSTRAINT app_role_pkey PRIMARY KEY (app_identity, name)
);
