#!/bin/bash
# ═══════════════════════════════════════════════════════════════
#  VPSGuard — Build completo
#
#  Compila TODO y deja un paquete listo para instalar en build/:
#    1. Borra binarios y builds viejos
#    2. Compila agente Go → linux-amd64 + linux-arm64
#    3. Compila backend (TypeScript → dist/)
#    4. Compila frontend (Vite → dist/)
#    5. Arma build/vpsguard-panel/ listo para copiar al VPS
#
#  Uso:   bash build.sh
#  Luego: copia build/vpsguard-panel/ al VPS y corre install.sh
# ═══════════════════════════════════════════════════════════════
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
log()  { echo -e "${CYAN}[*]${NC} $1"; }
ok()   { echo -e "  ${GREEN}✓${NC} $1"; }
warn() { echo -e "  ${YELLOW}⚠${NC} $1"; }
fail() { echo -e "  ${RED}✗${NC} $1"; exit 1; }

ROOT="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR="$ROOT/build"
PKG_DIR="$BUILD_DIR/vpsguard-panel"

# ── Usar el Node más nuevo disponible (Vite 8 requiere Node 20+) ──
NODE_MAJOR=$(node -v 2>/dev/null | sed 's/v//' | cut -d. -f1 || echo 0)
if [ "$NODE_MAJOR" -lt 20 ] && [ -d "$HOME/.nvm/versions/node" ]; then
  NEWEST=$(ls "$HOME/.nvm/versions/node" | sort -V | tail -1)
  if [ -n "$NEWEST" ]; then
    export PATH="$HOME/.nvm/versions/node/$NEWEST/bin:$PATH"
    echo -e "  ${YELLOW}⚠${NC} System Node is v$NODE_MAJOR — using nvm Node $NEWEST instead"
  fi
fi

VERSION=$(grep -oP '"version":\s*"\K[^"]+' "$ROOT/panel/backend/package.json" 2>/dev/null || echo "0.1.0")

echo ""
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo -e "${GREEN}  VPSGuard Build v$VERSION${NC}"
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo ""

# ── 1. Limpiar binarios y builds viejos ──
log "STEP 1/5 — Cleaning old binaries and builds..."

rm -rf "$BUILD_DIR"
rm -f "$ROOT/agent/vpsguard-agent" \
      "$ROOT/agent/vpsguard-agent-linux-amd64" \
      "$ROOT/agent/vpsguard-agent-linux-arm64"
rm -rf "$ROOT/panel/releases"                       # carpeta duplicada sin uso
rm -f "$ROOT/panel/backend/releases/"vpsguard-agent* 2>/dev/null || true
rm -rf "$ROOT/panel/backend/dist"
rm -rf "$ROOT/panel/frontend/dist"
mkdir -p "$ROOT/panel/backend/releases"
ok "Old binaries and builds removed"

# ── 2. Compilar agente Go ──
log "STEP 2/5 — Building Go agent (amd64 + arm64)..."

command -v go &>/dev/null || fail "Go not found. Install: https://go.dev/dl"
cd "$ROOT/agent"

LDFLAGS="-s -w -X vpsguard-agent/version.Version=$VERSION"

log "  Building linux-amd64..."
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags "$LDFLAGS" -o "$ROOT/panel/backend/releases/vpsguard-agent-linux-amd64" .
ok "vpsguard-agent-linux-amd64 ($(du -h "$ROOT/panel/backend/releases/vpsguard-agent-linux-amd64" | cut -f1))"

log "  Building linux-arm64..."
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -ldflags "$LDFLAGS" -o "$ROOT/panel/backend/releases/vpsguard-agent-linux-arm64" .
ok "vpsguard-agent-linux-arm64 ($(du -h "$ROOT/panel/backend/releases/vpsguard-agent-linux-arm64" | cut -f1))"

# Binario por defecto = amd64
cp "$ROOT/panel/backend/releases/vpsguard-agent-linux-amd64" "$ROOT/panel/backend/releases/vpsguard-agent"
chmod +x "$ROOT/panel/backend/releases/"vpsguard-agent*
ok "Default binary set (amd64)"

# ── 3. Compilar backend ──
log "STEP 3/5 — Building backend (TypeScript)..."

cd "$ROOT/panel/backend"
[ -d node_modules ] || { log "  Installing backend dependencies..."; npm install --silent; }
npm run build || fail "Backend build failed"
[ -f dist/index.js ] || fail "dist/index.js missing after build"
ok "Backend compiled → panel/backend/dist/"

# ── 4. Compilar frontend ──
log "STEP 4/5 — Building frontend (Vite)..."

cd "$ROOT/panel/frontend"
[ -d node_modules ] || { log "  Installing frontend dependencies..."; npm install --silent; }
npx vite build || fail "Frontend build failed"
[ -f dist/index.html ] || fail "dist/index.html missing after build"
ok "Frontend built → panel/frontend/dist/"

# ── 5. Armar paquete final ──
log "STEP 5/5 — Assembling install package..."

mkdir -p "$PKG_DIR/backend" "$PKG_DIR/frontend" "$PKG_DIR/agent"

# Backend: código fuente + compilado + config (sin node_modules — se instala en el VPS)
cp -r "$ROOT/panel/backend/src"           "$PKG_DIR/backend/"
cp -r "$ROOT/panel/backend/dist"          "$PKG_DIR/backend/"
cp -r "$ROOT/panel/backend/releases"      "$PKG_DIR/backend/"
cp    "$ROOT/panel/backend/package.json"  "$PKG_DIR/backend/"
cp    "$ROOT/panel/backend/package-lock.json" "$PKG_DIR/backend/" 2>/dev/null || true
cp    "$ROOT/panel/backend/tsconfig.json" "$PKG_DIR/backend/"
cp    "$ROOT/panel/backend/.env.example"  "$PKG_DIR/backend/"

# Frontend: solo el build (el VPS no necesita compilar)
cp -r "$ROOT/panel/frontend/dist"         "$PKG_DIR/frontend/"

# Instaladores
cp "$ROOT/panel/install.sh"               "$PKG_DIR/install.sh"
cp "$ROOT/agent/install.sh"               "$PKG_DIR/agent/install.sh"
[ -f "$ROOT/panel/versions.json" ] && cp "$ROOT/panel/versions.json" "$PKG_DIR/"
[ -f "$ROOT/CHANGELOG.md" ]        && cp "$ROOT/CHANGELOG.md"        "$PKG_DIR/"

chmod +x "$PKG_DIR/install.sh" "$PKG_DIR/agent/install.sh"

# Tarball para transferir fácil
cd "$BUILD_DIR"
tar -czf "vpsguard-panel-v$VERSION.tar.gz" vpsguard-panel
ok "Package: build/vpsguard-panel/"
ok "Tarball: build/vpsguard-panel-v$VERSION.tar.gz ($(du -h "vpsguard-panel-v$VERSION.tar.gz" | cut -f1))"

# ── Resumen ──
echo ""
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo -e "${GREEN}  ✅ Build v$VERSION completo${NC}"
echo -e "${GREEN}══════════════════════════════════════${NC}"
echo ""
echo "  Contenido de build/:"
echo "    vpsguard-panel/              ← carpeta lista para copiar al VPS"
echo "    vpsguard-panel-v$VERSION.tar.gz  ← lo mismo comprimido"
echo ""
echo "  Para instalar en el VPS:"
echo "    1. scp build/vpsguard-panel-v$VERSION.tar.gz root@TU_VPS:/root/"
echo "    2. ssh root@TU_VPS"
echo "    3. tar -xzf vpsguard-panel-v$VERSION.tar.gz"
echo "    4. bash vpsguard-panel/install.sh"
echo ""
echo "  El instalador detecta el pre-compilado y NO vuelve a compilar."
echo ""
