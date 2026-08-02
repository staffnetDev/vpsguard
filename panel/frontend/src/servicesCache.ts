// Shared cache for full service lists per agent
// Updated by ServicesTab / WatchedServices when they fetch service:list
// Read by ServersList / Dashboard to show accurate service status

const cache: Record<string, any[]> = {};
const timestamps: Record<string, number> = {};

export function setServiceCache(agentId: string, services: any[]) {
  cache[agentId] = services;
  timestamps[agentId] = Date.now();
}

export function getServiceCache(agentId: string): any[] | null {
  return cache[agentId] || null;
}

export function getServiceCacheAge(agentId: string): number {
  return timestamps[agentId] ? Date.now() - timestamps[agentId] : Infinity;
}
