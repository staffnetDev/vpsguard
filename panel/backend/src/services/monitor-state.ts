// Maps command_id → { targetId, since } for monitor check results
export const pendingChecks = new Map<string, { targetId: string; since: number }>();
