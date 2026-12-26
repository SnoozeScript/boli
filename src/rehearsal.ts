export const rehearsalLimit = 5 * 60;
export const rehearsalBase = "/api/workspace/rehearsal";
export type RehearsalSettings = { version: number; turnTools: boolean; consoleTest?: true };
export type RehearsalGrant = {
  grant: string;
  version: number;
  org_id: string;
  workspace_id: string;
  app_id: string;
};
