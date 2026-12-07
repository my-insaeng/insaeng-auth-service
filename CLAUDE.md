# CLAUDE.md

An insaeng TypeScript service, built from insaeng-service-template. It follows the canonical [insaeng service architecture](https://github.com/my-insaeng/insaeng-service-config/blob/main/ARCHITECTURE.md).

## Code rules

- Write no comments in code. Name things so the code explains itself.
- Pin every dependency to an exact version. `.npmrc` sets `save-exact=true`, so `pnpm add` does this.
