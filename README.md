# VPSGuard

Panel de gestión multi-servidor para administrar tus VPS desde un solo lugar: monitoreo en tiempo real, ejecución remota de comandos, gestión de servicios systemd, firewall, integración con paneles Xray/x-ui, y control + alertas por Telegram.

Compuesto por un **agente ligero en Go** que corre en cada VPS y un **panel web** (Node.js + React) que los orquesta. El agente abre una conexión WebSocket saliente hacia el panel, así que **no necesitas abrir puertos entrantes** en tus servidores.

> ⚠️ **Nota de seguridad antes de exponerlo a internet:** revisa la sección [Seguridad](#seguridad). Este proyecto está pensado para que un administrador gestione *sus propios* servidores; cualquier usuario autenticado del panel puede ejecutar comandos en los agentes conectados. Cámbiale la contraseña por defecto y el `JWT_SECRET` antes de usarlo en producción.

---

## Screenshots

![Dashboard](docs/dashboard.jpeg)
*Dashboard — vista en tiempo real de todos los VPS conectados*

![Service Manager](docs/service-manager.jpeg)
*Service Manager — gestión de servicios systemd multi-agente con estado real*

![Settings](docs/settings.jpeg)
*Settings — 2FA, bot de Telegram, URL del panel*

---

## Características

- **Dashboard en tiempo real** — CPU, RAM, disco, red y uptime de cada VPS vía heartbeat.
- **Terminal remota** — ejecuta comandos en cualquier agente desde el navegador.
- **Gestor de servicios systemd** — start/stop/restart/enable/disable con estado real, y creación de nuevas unidades desde plantillas (Node.js, Python, Go, Java, Docker).
- **Monitor de caídas** — vigila servicios, puertos TCP y endpoints HTTP; registra downtime y notifica.
- **Xray / x-ui / 3x-ui** — detección de versión, puertos de inbounds, conexiones activas, logs y actualización del core.
- **Firewall** — visualización y gestión de reglas iptables.
- **Bot de Telegram** — estado, control de servicios, reinicios y **alertas automáticas** cuando un servicio o VPS se cae (con aviso de recuperación).
- **Recuperación de contraseña por Telegram** — código de un solo uso al chat registrado.
- **Auto-actualización de agentes** — el panel sirve los binarios y los agentes se actualizan solos.
- **Seguridad** — JWT, 2FA (TOTP), cookies httpOnly, rate limiting.

## Arquitectura

```
┌──────────────┐         WebSocket saliente          ┌──────────────┐
│   Agente Go  │  ───────────────────────────────▶   │  Panel Web   │
│  (cada VPS)  │  ◀───────  comandos / config  ─────  │ Node + React │
└──────────────┘         heartbeat / métricas         └──────────────┘
                                                              │
                                                     ┌────────┴─────────┐
                                                     │ SQLite · Bot TG  │
                                                     └──────────────────┘
```

```
agent/                  # Agente Go (corre en cada VPS)
  config/  executor/  firewall/  heartbeat/
  monitor/  services/  updater/  version/  ws/  xray/
panel/
  backend/              # API Express + WebSocket + SQLite (TypeScript)
    src/api/            # Rutas REST
    src/auth/           # Login, JWT, 2FA, recuperación
    src/services/       # Bot Telegram, scheduler, alertas
    src/ws/             # Handler WebSocket de agentes
  frontend/             # SPA React + Vite + Tailwind
build.sh                # Compila todo y arma el paquete de instalación
```

## Requisitos

- **Node.js 20+** y npm (el panel)
- **Go 1.22+** (para compilar el agente)

## Compilar

`build.sh` limpia binarios viejos, cross-compila el agente (amd64 + arm64), compila backend y frontend, y deja un paquete listo en `build/`:

```bash
bash build.sh
```

Resultado:
- `build/vpsguard-panel/` — carpeta lista para copiar a un VPS
- `build/vpsguard-panel-vX.Y.Z.tar.gz` — lo mismo comprimido

## Instalación del panel

En el VPS que hará de panel:

```bash
tar -xzf vpsguard-panel-vX.Y.Z.tar.gz
sudo bash vpsguard-panel/install.sh
```

El instalador detecta el pre-compilado (no recompila), pide dominio/puerto/credenciales, crea el servicio systemd y, opcionalmente, configura Caddy con SSL automático (Let's Encrypt).

### Desarrollo local

```bash
# Backend
cd panel/backend
cp .env.example .env          # edita JWT_SECRET y ADMIN_PASSWORD
npm install && npm run build
node dist/index.js

# Frontend (otra terminal)
cd panel/frontend
npm install && npx vite build
```

## Instalación de un agente

Desde el panel: **Dashboard → Add Server** genera un token. En el VPS a monitorear, descarga el binario (botón **Agent**) y ejecútalo con el token y la URL del panel. El agente se registra, abre el WebSocket y empieza a reportar.

## Componentes

| Componente | Tecnología           | Puerto                    |
|------------|----------------------|---------------------------|
| Panel API  | Node.js / Express    | 3000                      |
| WebSocket  | ws                   | 3000 `/ws/agent`          |
| Frontend   | React / Vite         | servido por Express       |
| Agente     | Go                   | — (WebSocket saliente)    |

## Seguridad

Implementado:
- Autenticación **JWT** con cookies `httpOnly` `SameSite=Strict`.
- **2FA** (TOTP, compatible con Google Authenticator / Authy).
- **Rate limiting** en login, 2FA y recuperación de contraseña.
- Validación en el agente: solo unidades con prefijo `vpsguard-` pueden crearse/borrarse.

Antes de exponerlo a producción, ten en cuenta:
- El `.env.example` deja `JWT_SECRET` y `ADMIN_PASSWORD` en blanco: en el primer arranque el panel genera un secreto JWT fuerte y una contraseña admin aleatoria (que muestra una vez en el log). Para producción puedes fijarlos tú mismo (`openssl rand -hex 48` para el JWT).
- Cualquier usuario autenticado del panel puede ejecutar comandos en los agentes: trata el acceso al panel como acceso root a todos tus VPS.
- La base de datos SQLite guarda tokens de agente y secreto TOTP; protégela a nivel de sistema de archivos.
- Usa HTTPS siempre (el instalador lo automatiza con Caddy).

## Licencia

[MIT](./LICENSE)
