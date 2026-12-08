CREATE TABLE user_created (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id text NOT NULL,
    email text NOT NULL,
    created_at timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
    processed_at timestamptz
);

CREATE INDEX user_created_unprocessed ON user_created (id)
WHERE
    processed_at IS NULL;
