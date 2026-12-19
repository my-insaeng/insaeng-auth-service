-- squawk-ignore-file ban-drop-constraint, ban-drop-column, renaming-column, adding-serial-primary-key-field, constraint-missing-not-valid, adding-foreign-key-constraint
-- Reason: the grant table is small and admin-written, the service has not been released, and lock_timeout bounds each lock.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DELETE FROM "grant"
WHERE subject_kind <> 'user'
   OR NOT EXISTS (SELECT FROM "user" WHERE "user".id = "grant".subject_id);

ALTER TABLE "grant" DROP CONSTRAINT grant_pkey;

ALTER TABLE "grant" DROP COLUMN subject_kind;

ALTER TABLE "grant" RENAME COLUMN subject_id TO user_id;

ALTER TABLE "grant"
ADD CONSTRAINT grant_pkey PRIMARY KEY (user_id, app_identity, role);

ALTER TABLE "grant"
ADD CONSTRAINT grant_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user" (id) ON DELETE CASCADE;
