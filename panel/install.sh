#!/bin/bash
# VPSGuard Panel — Install / Uninstall
# Usage:  bash install.sh            — install
#         bash install.sh --uninstall — remove
#
# - Auto-instala requisitos faltantes (curl, Node.js 20+)
# - Log completo en /var/log/vpsguard-install.log
# - Progreso por pasos con porcentaje
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'

# ── Logging: todo lo que pasa queda en el log ──
LOG_FILE="/var/log/vpsguard-install.log"
if ! touch "$LOG_FILE" 2>/dev/null; then
  LOG_FILE="./vpsguard-install.log"
  touch "$LOG_FILE"
fi
exec > >(tee -a "$LOG_FILE") 2>&1
echo "════════════ Install run: $(date '+%Y-%m-%d %H:%M:%S') ════════════" >> /dev/null

CURRENT_STEP="starting"
TOTAL_STEPS=8

step() {
  CURRENT_STEP="$2"
  local pct=$(( $1 * 100 / TOTAL_STEPS ))
  echo ""
  echo -e "${CYAN}[${pct}%] STEP $1/$TOTAL_STEPS — $2${NC}"
}
log()  { echo -e "${CYAN}[*]${NC} $1"; }
ok()   { echo -e "  ${GREEN}✓${NC} $1"; }
warn() { echo -e "  ${YELLOW}⚠${NC} $1"; }
fail() {
  echo -e "  ${RED}✗ FAILED at step: $CURRENT_STEP${NC}"
  echo -e "  ${RED}✗ $1${NC}"
  echo -e "  Full log: ${YELLOW}$LOG_FILE${NC}"
  exit 1
}
trap 'echo -e "${RED}✗ Installation aborted at step: $CURRENT_STEP (line $LINENO)${NC}"; echo -e "  Full log: ${YELLOW}$LOG_FILE${NC}"' ERR

# ── Detectar gestor de paquetes ──
PKG_MGR=""
command -v apt-get &>/dev/null && PKG_MGR="apt"
command -v dnf &>/dev/null     && PKG_MGR="dnf"
[ -z "$PKG_MGR" ] && command -v yum &>/dev/null && PKG_MGR="yum"

pkg_install() {
  case "$PKG_MGR" in
    apt) apt-get update -qq && apt-get install -y -qq "$@" ;;
    dnf) dnf install -y -q "$@" ;;
    yum) yum install -y -q "$@" ;;
    *)   return 1 ;;
  esac
}

install_node20() {
  log "  Installing Node.js 20 via NodeSource..."
  case "$PKG_MGR" in
    apt)
      curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/dev/null 2>&1
      apt-get install -y -qq nodejs ;;
    dnf|yum)
      curl -fsSL https://rpm.nodesource.com/setup_20.x | bash - >/dev/null 2>&1
      pkg_install nodejs ;;
    *) fail "No supported package manager (apt/dnf/yum). Install Node.js 20+ manually: https://nodejs.org" ;;
  esac
}

# ── Uninstall ──
if [ "${1:-}" = "--uninstall" ]; then
  echo ""
  echo -e "${YELLOW}══════════════════════════════════════${NC}"
  echo -e "${YELLOW}  VPSGuard Panel — Uninstall${NC}"
  echo -e "${YELLOW}══════════════════════════════════════${NC}"
  echo ""
  warn "This will remove: service, /opt/vpsguard, database, and Caddy config."
  read -rp "Type 'yes' to confirm: " CONFIRM
  [ "$CONFIRM" != "yes" ] && { log "Aborted."; exit 0; }

  log "Stopping service..."
  systemctl stop vpsguard-panel 2>/dev/null || true
  systemctl disable vpsguard-panel 2>/dev/null || true
  rm -f /etc/systemd/system/vpsguard-panel.service
  systemctl daemon-reload
  ok "Service removed"

  log "Removing /opt/vpsguard..."
  rm -rf /opt/vpsguard
  ok "Files removed"

  log "Cleaning Caddy..."
  [ -f /etc/caddy/Caddyfile ] && sed -i '/vpsguard/d' /etc/caddy/Caddyfile 2>/dev/null || true
  systemctl reload caddy 2>/dev/null || true
  ok "Caddy cleaned"

  echo ""
  echo -e "${GREEN}══════════════════════════════════════${NC}"
  echo -e "${GREEN}  VPSGuard Panel uninstalled${NC}"
  echo -e "${GREEN}══════════════════════════════════════${NC}"
  exit 0
fi

# ── Install ──
echo ""
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo -e "${GREEN}  VPSGuard Panel Installer${NC}"
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo ""

# ── 1. Prerequisites (auto-install if missing) ──
step 1 "Checking & installing prerequisites"

[ "$EUID" -ne 0 ] && fail "Run as root: sudo bash install.sh"
ok "Running as root"

# curl
if command -v curl &>/dev/null; then
  ok "curl available"
else
  warn "curl not found — installing..."
  pkg_install curl || fail "Could not install curl. Install it manually."
  ok "curl installed"
fi

# Node.js 20+
NODE_OK=false
if command -v node &>/dev/null; then
  NODE_VER=$(node -v | sed 's/v//' | cut -d. -f1)
  [ "$NODE_VER" -ge 20 ] && NODE_OK=true
fi
if [ "$NODE_OK" = true ]; then
  ok "Node.js $(node -v)"
else
  if command -v node &>/dev/null; then
    warn "Node.js $(node -v) is too old (need 20+) — upgrading..."
  else
    warn "Node.js not found — installing..."
  fi
  install_node20
  command -v node &>/dev/null || fail "Node.js install failed. Check log: $LOG_FILE"
  NODE_VER=$(node -v | sed 's/v//' | cut -d. -f1)
  [ "$NODE_VER" -ge 20 ] || fail "Node.js 20+ still not available after install (found $(node -v))"
  ok "Node.js $(node -v) installed"
fi

command -v npm &>/dev/null || fail "npm not found (should come with Node.js)"
ok "npm $(npm -v)"

# Herramientas de compilación para módulos nativos (better-sqlite3)
if ! command -v make &>/dev/null || ! command -v g++ &>/dev/null; then
  warn "Build tools missing — installing (needed for better-sqlite3)..."
  case "$PKG_MGR" in
    apt)     pkg_install build-essential python3 || warn "Could not install build tools" ;;
    dnf|yum) pkg_install gcc-c++ make python3    || warn "Could not install build tools" ;;
  esac
fi
ok "Build tools available"

# ── 2. Locate source files ──
step 2 "Locating source files"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$SCRIPT_DIR/backend/package.json" ]; then
  SOURCE_DIR="$SCRIPT_DIR"
  ok "Source: $SOURCE_DIR"
elif [ -f "$(dirname "$SCRIPT_DIR")/backend/package.json" ]; then
  SOURCE_DIR="$(dirname "$SCRIPT_DIR")"
  ok "Source: $SOURCE_DIR"
else
  fail "Cannot find VPSGuard source. Run this script from the project directory."
fi

[ -d "$SOURCE_DIR/backend/src" ] || [ -f "$SOURCE_DIR/backend/dist/index.js" ] || fail "Missing backend/src or backend/dist"
[ -d "$SOURCE_DIR/frontend/src" ] || [ -f "$SOURCE_DIR/frontend/dist/index.html" ] || fail "Missing frontend/src or frontend/dist"
ok "All source files present"

# Detect pre-built package (from build.sh) — skips compilation entirely
PREBUILT_BACKEND=false
PREBUILT_FRONTEND=false
[ -f "$SOURCE_DIR/backend/dist/index.js" ]    && PREBUILT_BACKEND=true  && ok "Pre-built backend detected"
[ -f "$SOURCE_DIR/frontend/dist/index.html" ] && PREBUILT_FRONTEND=true && ok "Pre-built frontend detected"

# ── 3. Configuration ──
step 3 "Configuration"

DEFAULT_PORT=3000
read -rp "  Panel port [$DEFAULT_PORT]: " PANEL_PORT
PANEL_PORT=${PANEL_PORT:-$DEFAULT_PORT}

read -rp "  Domain (e.g. panel.midom.com, empty for IP only): " PANEL_DOMAIN
read -rp "  SSL with Caddy? (y/n) [n]: " USE_SSL
USE_SSL=${USE_SSL:-n}

read -rp "  Admin user [admin]: " ADMIN_USER
ADMIN_USER=${ADMIN_USER:-admin}

read -rp "  Admin password (empty = auto-generate): " ADMIN_PASS
[ -z "$ADMIN_PASS" ] && ADMIN_PASS=$(openssl rand -hex 8) && warn "Auto-generated password: $ADMIN_PASS"

JWT_SECRET=$(openssl rand -hex 32)
ok "Configuration complete"

# ── 4. Copy files ──
step 4 "Copying files to /opt/vpsguard"

INSTALL_DIR="/opt/vpsguard"
rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR"

# Copy panel/ directory
cp -r "$SOURCE_DIR" "$INSTALL_DIR/panel"
# Copy agent/, scripts/, CHANGELOG if at same level or inside SOURCE_DIR
for item in agent scripts CHANGELOG.md; do
  [ -e "$SOURCE_DIR/$item" ]       && cp -r "$SOURCE_DIR/$item" "$INSTALL_DIR/"
  [ -e "$(dirname "$SOURCE_DIR")/$item" ] && cp -r "$(dirname "$SOURCE_DIR")/$item" "$INSTALL_DIR/"
done

# Verify copy
[ -d "$INSTALL_DIR/panel/backend" ]  || fail "Copy failed: backend/ missing"
[ -d "$INSTALL_DIR/panel/frontend" ] || fail "Copy failed: frontend/ missing"
[ -f "$INSTALL_DIR/panel/backend/package.json" ] || fail "Copy failed: backend/package.json missing"
ok "Files copied to $INSTALL_DIR"

# ── 5. Create .env ──
step 5 "Creating .env"

if [ -n "$PANEL_DOMAIN" ]; then
  if [ "$USE_SSL" = "y" ]; then
    # Caddy termina SSL en 443 y proxea al puerto interno — URL pública SIN puerto
    PANEL_URL="https://$PANEL_DOMAIN"
  else
    PANEL_URL="http://$PANEL_DOMAIN:$PANEL_PORT"
  fi
else
  if [ "$USE_SSL" = "y" ]; then
    PANEL_URL="https://localhost:$PANEL_PORT"
  else
    PANEL_URL="http://localhost:$PANEL_PORT"
  fi
fi

PANEL_VERSION=$(grep -oP '"version":\s*"\K[^"]+' "$INSTALL_DIR/panel/backend/package.json" 2>/dev/null || echo "0.1.0")

cat > "$INSTALL_DIR/panel/backend/.env" << EOF
JWT_SECRET=$JWT_SECRET
ADMIN_USER=$ADMIN_USER
ADMIN_PASSWORD=$ADMIN_PASS
PORT=$PANEL_PORT
PANEL_URL=$PANEL_URL
PANEL_VERSION=$PANEL_VERSION
EOF

[ -f "$INSTALL_DIR/panel/backend/.env" ] || fail "Failed to create .env"
ok ".env created (PORT=$PANEL_PORT)"

# ── 6. Build backend ──
step 6 "Preparing backend"

cd "$INSTALL_DIR/panel/backend"
if [ "$PREBUILT_BACKEND" = true ]; then
  log "  Pre-built detected — installing runtime dependencies only..."
  npm install --omit=dev --silent || fail "npm install failed in backend/"
  ok "Runtime dependencies installed (no compilation needed)"
else
  log "  Installing npm dependencies..."
  npm install --silent || fail "npm install failed in backend/"
  [ -d "node_modules" ] || fail "node_modules/ not found after npm install"
  ok "npm packages installed"

  log "  Compiling TypeScript..."
  npm run build || fail "Backend build failed (npm run build)"
  [ -f "dist/index.js" ] || fail "dist/index.js not found after build"
  ok "Backend compiled"
fi

log "  Rebuilding native modules..."
npm rebuild better-sqlite3 &>/dev/null || true
ok "Native modules rebuilt"

# ── 7. Build frontend ──
step 7 "Preparing frontend"

cd "$INSTALL_DIR/panel/frontend"
if [ "$PREBUILT_FRONTEND" = true ]; then
  ok "Pre-built frontend — nothing to compile"
else
  log "  Installing npm dependencies..."
  npm install --silent || fail "npm install failed in frontend/"
  [ -d "node_modules" ] || fail "node_modules/ not found after npm install"
  ok "npm packages installed"

  log "  Building with Vite..."
  npx vite build || fail "Frontend build failed (vite build)"
  [ -f "dist/index.html" ] || fail "dist/index.html not found after build"
  ok "Frontend built"
fi

# ── 8. Systemd service + Caddy ──
step 8 "Creating systemd service + starting panel"

NODE_BIN="$(which node)"
cat > /etc/systemd/system/vpsguard-panel.service << EOF
[Unit]
Description=VPSGuard Panel
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$INSTALL_DIR/panel/backend
ExecStart=$NODE_BIN dist/index.js
Restart=always
RestartSec=5
User=root
Environment=HOME=/root

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable vpsguard-panel
systemctl restart vpsguard-panel

# Verify
sleep 2
SERVICE_STATUS="$(systemctl is-active vpsguard-panel 2>/dev/null || echo 'inactive')"
if [ "$SERVICE_STATUS" = "active" ]; then
  ok "Service running (port $PANEL_PORT)"
else
  warn "Service not active. Check: sudo journalctl -fu vpsguard-panel"
  warn "Common fix: cd $INSTALL_DIR/panel/backend && npm install && npm run build"
fi

# ── 9. Caddy SSL ──
if [ "$USE_SSL" = "y" ] && [ -n "$PANEL_DOMAIN" ]; then
  log "  Setting up Caddy..."
  command -v caddy &>/dev/null || {
    apt-get install -y debian-keyring debian-archive-keyring apt-transport-https &>/dev/null
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg &>/dev/null
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list &>/dev/null
    apt-get update &>/dev/null && apt-get install -y caddy &>/dev/null
  }
  cat > /etc/caddy/Caddyfile << EOF
$PANEL_DOMAIN {
    reverse_proxy localhost:$PANEL_PORT
}
EOF
  systemctl restart caddy 2>/dev/null || warn "Caddy failed to start — check config"
  ok "Caddy configured for $PANEL_DOMAIN"
fi

# ── 10. Save Panel URL in DB ──
if [ "$SERVICE_STATUS" = "active" ] && [ -n "$PANEL_DOMAIN" ]; then
  TOKEN=$(curl -s http://localhost:$PANEL_PORT/api/auth/login \
    -X POST -H 'Content-Type: application/json' \
    -d "{\"username\":\"$ADMIN_USER\",\"password\":\"$ADMIN_PASS\"}" | \
    python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('token','') or d.get('temp_token',''))" 2>/dev/null || true)
  if [ -n "$TOKEN" ]; then
    curl -s http://localhost:$PANEL_PORT/api/settings/panel-url \
      -X PUT -H "Authorization: Bearer $TOKEN" \
      -H 'Content-Type: application/json' \
      -d "{\"panel_url\":\"$PANEL_URL\"}" >/dev/null || true
    ok "Panel URL saved in DB"
  fi
fi

# ── Summary ──
echo ""
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo -e "${GREEN}  VPSGuard Panel installed!${NC}"
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo ""
echo "  URL:       $PANEL_URL"
echo "  User:      $ADMIN_USER"
echo "  Password:  $ADMIN_PASS"
echo ""
if [ "$SERVICE_STATUS" = "active" ]; then
  echo -e "  ${GREEN}✓ Service is running${NC}"
else
  echo -e "  ${YELLOW}⚠ Service is NOT running${NC}"
  echo "  Fix:  sudo journalctl -fu vpsguard-panel"
fi
echo ""
echo "  Manage:  sudo systemctl [start|stop|restart|status] vpsguard-panel"
echo "  Logs:    sudo journalctl -fu vpsguard-panel"
echo "  Uninstall:  bash $0 --uninstall"
echo ""
