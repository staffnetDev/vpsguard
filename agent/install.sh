#!/bin/bash
# VPSGuard Agent Installer
# Usage: bash install.sh <panel_url> <token> <agent_id>
# Example: bash install.sh http://panel.example.com:3000 mytoken my-vps-1

set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'

# ── Logging ──
LOG_FILE="/var/log/vpsguard-agent-install.log"
if ! touch "$LOG_FILE" 2>/dev/null; then
  LOG_FILE="./vpsguard-agent-install.log"
  touch "$LOG_FILE"
fi
exec > >(tee -a "$LOG_FILE") 2>&1

CURRENT_STEP="starting"
log()  { CURRENT_STEP="$1"; echo -e "${CYAN}[*]${NC} $1"; }
ok()   { echo -e "  ${GREEN}✓${NC} $1"; }
warn() { echo -e "  ${YELLOW}⚠${NC} $1"; }
fail() {
  echo -e "  ${RED}✗ FAILED at: $CURRENT_STEP${NC}"
  echo -e "  ${RED}✗ $1${NC}"
  echo -e "  Full log: ${YELLOW}$LOG_FILE${NC}"
  exit 1
}
trap 'echo -e "${RED}✗ Install aborted at: $CURRENT_STEP (line $LINENO)${NC}"; echo -e "  Log: ${YELLOW}$LOG_FILE${NC}"' ERR

# ── Args ──
PANEL_URL="${1:-}"
TOKEN="${2:-}"
AGENT_ID="${3:-$(hostname)}"

[ -z "$PANEL_URL" ] && fail "Usage: bash install.sh <panel_url> <token> [agent_id]"
[ -z "$TOKEN" ]     && fail "Usage: bash install.sh <panel_url> <token> [agent_id]"

# Normalize: strip trailing slash and any /ws/agent suffix (store base HTTP URL)
PANEL_URL="${PANEL_URL%/}"
PANEL_URL="${PANEL_URL%/ws/agent}"
PANEL_URL="${PANEL_URL%/ws}"

echo ""
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo -e "${GREEN}  VPSGuard Agent Installer${NC}"
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo ""
log "Panel: $PANEL_URL"
log "Agent ID: $AGENT_ID"
echo ""

# ── Root check ──
[ "$EUID" -ne 0 ] && fail "Please run as root (sudo bash install.sh ...)"

# ── Requirements check (auto-install curl if missing) ──
log "Checking requirements..."
if ! command -v curl &>/dev/null; then
  warn "curl not found — installing..."
  if command -v apt-get &>/dev/null; then apt-get update -qq && apt-get install -y -qq curl
  elif command -v dnf &>/dev/null; then dnf install -y -q curl
  elif command -v yum &>/dev/null; then yum install -y -q curl
  else fail "curl not found and no package manager available"
  fi
fi
ok "curl available"
command -v systemctl &>/dev/null || fail "systemd not found — this installer requires a systemd-based Linux"
ok "systemd available"

# ── Directories ──
log "Creating directories..."
mkdir -p /usr/local/bin /etc/vpsguard /var/log/vpsguard
ok "Directories ready"

# ── Detect arch ──
log "Detecting architecture..."
ARCH=$(uname -m)
ok "Architecture: $ARCH"

# ── Download binary ──
log "Downloading agent binary from panel..."
DOWNLOAD_URL="$PANEL_URL/api/agents/download?arch=$ARCH"
if curl -fsSL --connect-timeout 15 --max-time 120 "$DOWNLOAD_URL" -o /usr/local/bin/vpsguard-agent; then
  ok "Binary downloaded (arch=$ARCH)"
else
  warn "Arch-specific download failed, trying default binary..."
  if curl -fsSL --connect-timeout 15 --max-time 120 "$PANEL_URL/api/agents/download" -o /usr/local/bin/vpsguard-agent; then
    ok "Default binary downloaded"
  else
    fail "Download failed. Is the panel running at $PANEL_URL ?"
  fi
fi
chmod +x /usr/local/bin/vpsguard-agent
ok "Binary installed at /usr/local/bin/vpsguard-agent"

# ── Write config ──
log "Writing config..."
cat > /etc/vpsguard/agent.yml << EOF
agent_id: "${AGENT_ID}"
panel_url: "${PANEL_URL}"
token: "${TOKEN}"
heartbeat_interval: 10
services:
  - x-ui
  - sshd
  - nginx
  - docker
  - mysql
  - postgresql
  - apache2
log_dir: "/var/log/vpsguard"
EOF
chmod 600 /etc/vpsguard/agent.yml
ok "Config written to /etc/vpsguard/agent.yml"

# ── Install systemd service ──
log "Installing systemd service..."
cat > /etc/systemd/system/vpsguard-agent.service << 'SVC'
[Unit]
Description=VPSGuard Agent - VPS monitoring and remote command execution
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/vpsguard-agent
Restart=always
RestartSec=10
StartLimitIntervalSec=60
StartLimitBurst=3
User=root
Environment=HOME=/root

[Install]
WantedBy=multi-user.target
SVC

systemctl daemon-reload
systemctl enable vpsguard-agent
systemctl restart vpsguard-agent
ok "Service installed and started"

# ── Verify ──
sleep 2
STATUS=$(systemctl is-active vpsguard-agent 2>/dev/null || echo "inactive")

echo ""
echo -e "${GREEN}══════════════════════════════════════${NC}"
if [ "$STATUS" = "active" ]; then
  echo -e "${GREEN}  ✅ VPSGuard Agent installed!${NC}"
  echo -e "${GREEN}══════════════════════════════════════${NC}"
  echo ""
  echo "  Agent ID:  $AGENT_ID"
  echo "  Panel:     $PANEL_URL"
  echo ""
  echo "  Logs:    journalctl -fu vpsguard-agent"
  echo "  Status:  systemctl status vpsguard-agent"
else
  echo -e "${YELLOW}  ⚠ Agent installed but not running${NC}"
  echo -e "${GREEN}══════════════════════════════════════${NC}"
  echo ""
  warn "Check logs: journalctl -fu vpsguard-agent"
fi
echo ""
