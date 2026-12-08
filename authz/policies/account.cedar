permit (
  principal is User,
  action in [Action::"devices:read", Action::"devices:revoke"],
  resource is Device
)
when { resource.owner == principal };
