import { z } from "@hono/zod-openapi";

const SyncStatusSchema = z
  .discriminatedUnion("outcome", [
    z.object({ outcome: z.literal("ready"), inertGrants: z.number().int() }),
    z.object({
      outcome: z.literal("conflict"),
      reason: z.string(),
      message: z.string(),
      inertGrants: z.number().int(),
    }),
  ])
  .openapi("SyncStatus", {
    description: "The last sync's outcome for one app or client",
  });

const AppRoleSchema = z.object({ name: z.string(), description: z.string() });

const ClientGrantSchema = z.object({
  app: z.string(),
  roles: z.array(z.string()),
});

const RegistryAppSchema = z
  .object({
    identity: z.string(),
    name: z.string(),
    displayName: z.string(),
    roles: z.array(AppRoleSchema),
    enabled: z.boolean(),
  })
  .openapi("RegistryApp");

const RegistryClientSchema = z
  .object({
    id: z.string(),
    type: z.enum(["public", "service"]),
    redirectUris: z.array(z.string()),
    grantTypes: z.array(z.string()),
    apps: z.array(z.string()),
    grants: z.array(ClientGrantSchema),
    enabled: z.boolean(),
  })
  .openapi("RegistryClient");

const InertGrantSchema = z.object({
  subject: z.object({ kind: z.enum(["user", "client"]), id: z.string() }),
  app: z.string(),
  role: z.string(),
});

export const RegistryStatusSchema = z
  .object({
    lastSyncedAt: z.iso.datetime().optional().openapi({
      description: "When the last sync ran; absent until the first sync",
    }),
    apps: z.array(
      z.object({
        app: RegistryAppSchema,
        status: SyncStatusSchema.optional(),
      }),
    ),
    clients: z.array(
      z.object({
        client: RegistryClientSchema,
        status: SyncStatusSchema.optional(),
      }),
    ),
    inertGrants: z.array(
      z.object({ app: z.string(), grants: z.array(InertGrantSchema) }),
    ),
  })
  .openapi("RegistryStatus");

export type RegistryStatusResponse = z.infer<typeof RegistryStatusSchema>;
