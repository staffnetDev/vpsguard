import { Router, Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { getDb } from '../db/index.js';
import { decryptToken } from '../auth/token-crypto.js';

const router = Router();

const RELEASES_DIR = path.resolve(import.meta.dirname!, '../../releases');
if (!fs.existsSync(RELEASES_DIR)) fs.mkdirSync(RELEASES_DIR, { recursive: true });

const PANEL_VERSION = process.env.PANEL_VERSION || 'v0.1.0';

// Map uname -m output to Go arch names
const ARCH_MAP: Record<string, string> = {
  'x86_64': 'amd64',
  'amd64': 'amd64',
  'aarch64': 'arm64',
  'arm64': 'arm64',
  'armv7l': 'arm64',
};

function getAgentBinaryPath(arch?: string, version?: string): string | null {
  if (arch) {
    const name = version ? `vpsguard-agent-linux-${arch}-${version}` : `vpsguard-agent-linux-${arch}`;
    const p = path.join(RELEASES_DIR, name);
    if (fs.existsSync(p)) return p;
  }
  // fallback: default binary (amd64)
  const name = version ? `vpsguard-agent-${version}` : 'vpsguard-agent';
  const p = path.join(RELEASES_DIR, name);
  return fs.existsSync(p) ? p : null;
}

// GET /api/agents/:id/download — serve agent binary for download
router.get('/:id/download', (req: Request, res: Response) => {
  const version = req.query.version as string | undefined;
  const archRaw = req.query.arch as string | undefined;
  const arch = archRaw ? ARCH_MAP[archRaw] || archRaw : undefined;
  const binPath = getAgentBinaryPath(arch, version);
  if (!binPath) return res.status(404).json({ error: `No agent binary for arch=${arch || 'default'}. Upload one first via POST /api/agents/:id/upload` });
  const filename = arch ? `vpsguard-agent-linux-${arch}` : 'vpsguard-agent';
  res.download(binPath, filename);
});

const MAX_UPLOAD_SIZE = 100 * 1024 * 1024; // 100 MB

// POST /api/agents/:id/upload — upload a new agent binary version
router.post('/:id/upload', (req: Request, res: Response) => {
  const version = req.query.version as string || PANEL_VERSION;
  const destName = `vpsguard-agent-${version}`;
  const destPath = path.join(RELEASES_DIR, destName);
  const latestPath = path.join(RELEASES_DIR, 'vpsguard-agent');

  let totalBytes = 0;
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => {
    totalBytes += chunk.length;
    if (totalBytes > MAX_UPLOAD_SIZE) {
      req.destroy(new Error('Upload too large'));
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    const buf = Buffer.concat(chunks);
    if (buf.length === 0) return res.status(400).json({ error: 'Empty binary' });
    fs.writeFileSync(destPath, buf);
    fs.chmodSync(destPath, 0o755);
    fs.copyFileSync(destPath, latestPath);
    fs.chmodSync(latestPath, 0o755);
    res.json({ version, size: buf.length, message: `Agent binary ${version} uploaded and set as latest` });
  });
  req.on('error', (err) => {
    if ((err as any).message === 'Upload too large') {
      return res.status(413).json({ error: 'Upload exceeds 100 MB limit' });
    }
    res.status(500).json({ error: 'Upload failed' });
  });
});

// GET /api/agents/:id/versions — list available versions
router.get('/:id/versions', (_req: Request, res: Response) => {
  const files = fs.readdirSync(RELEASES_DIR).filter(f => f.startsWith('vpsguard-agent-'));
  const versions = files.map(f => f.replace('vpsguard-agent-', '')).sort();
  res.json({ versions, latest: fs.existsSync(path.join(RELEASES_DIR, 'vpsguard-agent')) });
});

// POST /api/agents/:id/install-script
router.post('/:id/install-script', (req: Request, res: Response) => {
  const { id } = req.params;
  const agent = getDb().prepare('SELECT id, name, token FROM agents WHERE id = ?').get(id) as any;
  if (!agent) return res.status(404).json({ error: 'Agent not found' });

  const savedUrl = getDb().prepare("SELECT value FROM config WHERE key = 'panel_url'").get() as { value: string } | undefined;
  const panelUrl = savedUrl?.value || process.env.PANEL_URL || `http://localhost:3000`;
  const agentId = agent.id as string;
  const agentToken = decryptToken(agent.token as string);

  const script = `#!/bin/bash
# VPSGuard Agent Installer — generated for ${agent.name} (${agent.id})
set -euo pipefail

if [ "$EUID" -ne 0 ]; then
  echo "Please run as root"
  exit 1
fi

# Log everything to file
LOG_FILE="/var/log/vpsguard-agent-install.log"
touch "$LOG_FILE" 2>/dev/null || LOG_FILE="./vpsguard-agent-install.log"
exec > >(tee -a "$LOG_FILE") 2>&1
trap 'echo "[!] Install FAILED (line $LINENO). Full log: $LOG_FILE"' ERR

PANEL_URL="${panelUrl}"
AGENT_ID="${agentId}"
AGENT_TOKEN="${agentToken}"

echo "[*] Checking requirements..."
if ! command -v curl &>/dev/null; then
  echo "    curl not found — installing..."
  if command -v apt-get &>/dev/null; then apt-get update -qq && apt-get install -y -qq curl
  elif command -v dnf &>/dev/null; then dnf install -y -q curl
  elif command -v yum &>/dev/null; then yum install -y -q curl
  else echo "ERROR: curl missing and no package manager found"; exit 1
  fi
fi
command -v systemctl &>/dev/null || { echo "ERROR: systemd required"; exit 1; }
echo "    OK: curl + systemd available"

echo "[*] Creating directories..."
mkdir -p /usr/local/bin /etc/vpsguard /var/log/vpsguard

echo "[*] Detecting system architecture..."
ARCH=$(uname -m)
echo "    Architecture: $ARCH"

echo "[*] Downloading agent binary..."
DOWNLOAD_URL="$PANEL_URL/api/agents/download?arch=$ARCH"
curl -fsSL --connect-timeout 10 "$DOWNLOAD_URL" -o /usr/local/bin/vpsguard-agent || {
  echo "WARN: Arch-specific download failed, trying default binary..."
  curl -fsSL --connect-timeout 10 "$PANEL_URL/api/agents/download" -o /usr/local/bin/vpsguard-agent || {
    echo "ERROR: Download failed. Check panel URL: $PANEL_URL"
    exit 1
  }
}
chmod +x /usr/local/bin/vpsguard-agent

echo "[*] Writing config..."
cat > /etc/vpsguard/agent.yml << EOF
agent_id: "$AGENT_ID"
panel_url: "$PANEL_URL"
token: "$AGENT_TOKEN"
heartbeat_interval: 10
services:
  - x-ui
  - sshd
  - nginx
  - docker
  - mysql
  - postgresql
  - apache2
EOF

# 🔒 Restrict config permissions
chmod 600 /etc/vpsguard/agent.yml

echo "[*] Installing systemd service..."
cat > /etc/systemd/system/vpsguard-agent.service << 'SVC'
[Unit]
Description=VPSGuard Agent
After=network.target

[Service]
Type=simple
ExecStart=/usr/local/bin/vpsguard-agent
Restart=always
RestartSec=10
User=root

[Install]
WantedBy=multi-user.target
SVC

systemctl daemon-reload
systemctl enable vpsguard-agent
systemctl start vpsguard-agent

echo ""
echo "==========================================="
echo "  ✅ VPSGuard Agent installed for ${agent.name}"
echo "  ID: ${agent.id}"
echo "==========================================="
systemctl status vpsguard-agent --no-pager | head -5
`;

  res.json({
    agent_id: id,
    install_script: script,
    // Remove token from visible URLs — use copy-paste script instead
    note: "Copy the install_script content or use: bash <(curl -sL '" + panelUrl + "/api/agents/" + id + "/install-script' | python3 -c \"import sys,json; print(json.load(sys.stdin)['install_script'])\")"
  });
});

export default router;
