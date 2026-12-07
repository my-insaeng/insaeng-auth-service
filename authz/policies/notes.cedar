permit (
  principal in Role::"viewer",
  action in [Action::"notes:list", Action::"notes:read"],
  resource is Note
);

permit (
  principal in Role::"editor",
  action in [
    Action::"notes:create",
    Action::"notes:list",
    Action::"notes:read"
  ],
  resource is Note
);

permit (
  principal is User,
  action == Action::"notes:delete",
  resource is Note
)
when { resource.owner == principal };
