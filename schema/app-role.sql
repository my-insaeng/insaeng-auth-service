CREATE TABLE app_role (
    app_identity text COLLATE "C" NOT NULL,
    name text COLLATE "C" NOT NULL,
    description text NOT NULL,
    PRIMARY KEY (app_identity, name)
);
