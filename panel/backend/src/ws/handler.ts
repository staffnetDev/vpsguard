import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import bcrypt from 'bcryptjs';
import { handleAgentMessage } from './agent-handler.js';
import { getDb } from '../db/index.js';
import { agentManager } from '../services/agent-manager.js';

export function setupWebSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws/agent' });

  wss.on('connection', (ws: WebSocket, req) => {
    const url = new URL(req.url || '', 'http://localhost');
    const token = url.searchParams.get('token') || extractBearerToken(req);

    if (!token) {
      ws.close(4001, 'Authentication required');
      return;
    }

    const db = getDb();
    // Find agent by token_hash only (bcrypt). No plaintext comparison.
    const agents = db.prepare('SELECT id, token_hash FROM agents').all() as { id: string; token_hash: string }[];
    
    const match = agents.find(a => a.token_hash && bcrypt.compareSync(token, a.token_hash));

    if (!match) {
      ws.close(4001, 'Invalid token');
      return;
    }

    const agentId = match.id;
    agentManager.registerConnection(agentId, ws);

    ws.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString());
        handleAgentMessage(agentId, message);
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON' }));
      }
    });

    ws.on('close', () => {
      agentManager.removeConnection(agentId);
    });

    ws.on('error', () => {
      agentManager.removeConnection(agentId);
    });

    ws.send(JSON.stringify({ type: 'registered', agent_id: agentId }));
  });

  return wss;
}

function extractBearerToken(req: { headers: Record<string, string | string[] | undefined> }): string | null {
  const auth = req.headers['authorization'];
  if (!auth || Array.isArray(auth)) return null;
  const parts = auth.split(' ');
  return parts[0] === 'Bearer' && parts[1] ? parts[1] : null;
}
