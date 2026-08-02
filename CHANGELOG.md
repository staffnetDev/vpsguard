# Changelog

## v0.1.5 — Endurecimiento de seguridad

- **JWT**: eliminado el secreto hardcodeado de respaldo; si no hay `JWT_SECRET` se genera uno fuerte y se persiste (las sesiones sobreviven reinicios). El env tiene prioridad.
- **Tokens de agente cifrados en reposo** (AES-256-GCM); un backup filtrado de la DB ya no expone tokens usables. La autenticación sigue usando el hash bcrypt. Migración automática de tokens antiguos.
- **Contraseña admin**: eliminado el `admin123` hardcodeado y la comparación en texto plano. En el primer arranque se hashea la contraseña configurada o se genera una aleatoria (se muestra una vez en el log).
- Token de Telegram enmascarado en la API de settings.

## v0.1.4

- Recuperación de contraseña vía Telegram (código de un solo uso, expira en 10 min, rate limited)
- Endpoint de logout que limpia la cookie de sesión

## v0.1.3

- Buscador de servicios ahora encuentra unidades instaladas aunque no estén cargadas (`list-unit-files`)
- Estado `enabled` correcto y parseo robusto de servicios fallidos
- Botones de acción de servicios coloreados según estado (start/stop/restart/enable)

## v0.1.2

- Pestaña Xray rediseñada: versión limpia, estado servicio vs proceso, puertos de inbounds, conexiones por puerto, logs (access/error), uptime y RAM del proceso xray
- Service Manager muestra estado real del servicio (systemctl) y botones coloreados por estado

## v0.1.1

- Alertas de Telegram cuando un servicio o VPS se cae (con periodo de gracia y aviso de recuperación)
- Watch list de servicios sincronizada entre panel, agente y bot (comando `agent:watch`)
- Alias de servicios entre distros (sshd↔ssh, apache2↔httpd, mysql↔mariadb)
- Corrección de lectura de chats de Telegram (las alertas no llegaban)

## v0.1.0

- Navegación por URL: refrescar la página mantiene la sección/pestaña actual
- Tasks acepta cualquier comando (se removió la lista blanca restrictiva)
- Panel web, agente Go, heartbeat, comandos remotos, monitor de caídas
- 2FA con TOTP, tema dark/light, gestor de servicios, firewall, alertas Telegram
- Auto-update de agentes, cross-compile amd64 + arm64
- Autenticación por cookie httpOnly + Bearer fallback
- Script de instalación/desinstalación del panel con SSL vía Caddy
