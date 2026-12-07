CREATE TABLE notes (
    id text COLLATE "C" PRIMARY KEY,
    owner_id text COLLATE "C" NOT NULL,
    title text NOT NULL CONSTRAINT notes_title_length CHECK (char_length(title) BETWEEN 1 AND 200),
    body text NOT NULL,
    created_at timestamptz NOT NULL
);

CREATE INDEX notes_owner_id_created_at_idx ON notes (owner_id, created_at);
