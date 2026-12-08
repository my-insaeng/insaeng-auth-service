SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS "grant" (
    subject_kind text COLLATE "C",
    subject_id text COLLATE "C",
    app_identity text COLLATE "C",
    role text COLLATE "C",
    created_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT grant_pkey PRIMARY KEY (subject_kind, subject_id, app_identity, role),
    CONSTRAINT grant_subject_kind_check CHECK (subject_kind IN ('user'::text, 'client'::text))
);

CREATE INDEX IF NOT EXISTS grant_app_identity_idx ON "grant" (app_identity);
