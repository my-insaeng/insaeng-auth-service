import type { App } from "./registry-entity.js";

export interface AppsRepo {
  listApps(): Promise<App[]>;
}
