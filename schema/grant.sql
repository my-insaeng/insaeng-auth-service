CREATE TABLE "grant" (
    user_id text COLLATE "C" NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    app_identity text COLLATE "C" NOT NULL,
    role text COLLATE "C" NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, app_identity, role)
);

CREATE INDEX grant_app_identity_idx ON "grant" (app_identity);
