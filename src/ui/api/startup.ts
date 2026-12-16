export type Startup =
  | { state: "checking" }
  | { state: "ready"; version?: string }
  | { state: "failed"; message: string | null }
  | { state: "refused"; built: string; found: string };
