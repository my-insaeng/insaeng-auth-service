permit (
  principal in Role::"admin",
  action in [Action::"users:list", Action::"users:ban"],
  resource is UserDirectory
);

permit (
  principal in Role::"admin",
  action in [Action::"grants:read", Action::"grants:write"],
  resource is GrantLedger
);

permit (
  principal in Role::"admin",
  action == Action::"registry:read",
  resource is AppRegistry
);
