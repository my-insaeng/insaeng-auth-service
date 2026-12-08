SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS user_created (
    id bigint GENERATED ALWAYS AS IDENTITY,
    user_id text NOT NULL,
    email text NOT NULL,
    created_at timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
    processed_at timestamptz,
    CONSTRAINT user_created_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS user_created_unprocessed ON user_created (id) WHERE (processed_at IS NULL);
