import { WebSocket } from 'ws';
import { getDb } from '../db/index.js';

interface ConnectedAgent {
  ws: WebSocket;
  agentId: string;
  connectedAt: Date;
}

class AgentManager {
  private connections = new Map<string, ConnectedAgent>();

  registerConnection(agentId: string, ws: WebSocket): void {
    this.connections.set(agentId, { ws, agentId, connectedAt: new Date() });
    const db = getDb();
    db.prepare('UPDATE agents SET status = ?, last_heartbeat = datetime(\'now\') WHERE id = ?')
      .run('online', agentId);
  }

  removeConnection(agentId: string): void {
    this.connections.delete(agentId);
    const db = getDb();
    db.prepare('UPDATE agents SET status = ? WHERE id = ?')
      .run('offline', agentId);
  }

  sendCommand(agentId: string, payload: Record<string, unknown>): boolean {
    const agent = this.connections.get(agentId);
    if (!agent || agent.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    agent.ws.send(JSON.stringify(payload));
    return true;
  }

  isOnline(agentId: string): boolean {
    const agent = this.connections.get(agentId);
    return !!agent && agent.ws.readyState === WebSocket.OPEN;
  }

  getOnlineAgents(): string[] {
    const online: string[] = [];
    for (const [id, agent] of this.connections) {
      if (agent.ws.readyState === WebSocket.OPEN) {
        online.push(id);
      }
    }
    return online;
  }

  getConnection(agentId: string): ConnectedAgent | undefined {
    return this.connections.get(agentId);
  }
}

export const agentManager = new AgentManager();
