CREATE TABLE "grant" (
    subject_kind text COLLATE "C" NOT NULL CHECK (subject_kind IN ('user', 'client')),
    subject_id text COLLATE "C" NOT NULL,
    app_identity text COLLATE "C" NOT NULL,
    role text COLLATE "C" NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (subject_kind, subject_id, app_identity, role)
);

CREATE INDEX grant_app_identity_idx ON "grant" (app_identity);
