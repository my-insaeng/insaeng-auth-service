import { insaeng } from "@insaeng/eslint-config";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig(
  globalIgnores(["dist/"]),
  insaeng({ tsconfigRootDir: import.meta.dirname }),
);
