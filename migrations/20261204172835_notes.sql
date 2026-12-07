SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS notes (
    id text COLLATE "C",
    owner_id text COLLATE "C" NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT notes_pkey PRIMARY KEY (id),
    CONSTRAINT notes_title_length CHECK (char_length(title) >= 1 AND char_length(title) <= 200)
);

CREATE INDEX IF NOT EXISTS notes_owner_id_created_at_idx ON notes (owner_id, created_at);
