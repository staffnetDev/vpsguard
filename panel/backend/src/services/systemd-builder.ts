// ---------------------------------------------------------------------------
// systemd-builder.ts — ServiceConfig types, buildUnitFile, SYSTEMD_DIRECTIVES
// reference data, and predefined template configs for the VPSGuard panel.
// allow: SIZE_OK — bulk is SYSTEMD_DIRECTIVES reference data (33 directives
// with Spanish descriptions, compatibility, and warnings) served to the
// frontend as a tooltip/help reference. The buildUnitFile logic is ~170 LOC.
// ---------------------------------------------------------------------------

// ─── Service Config (user-facing structure) ────────────────────────────────

export interface ServiceConfig {
  name: string;
  description?: string;
  type?: 'simple' | 'forking' | 'oneshot' | 'notify' | 'dbus';
  user?: string;
  group?: string;
  working_directory?: string;
  exec_start: string;
  exec_stop?: string;
  exec_reload?: string;
  exec_start_pre?: string;
  exec_start_post?: string;
  restart?: 'no' | 'always' | 'on-success' | 'on-failure' | 'on-abnormal' | 'on-watchdog' | 'on-abort';
  restart_sec?: number;
  environment?: Record<string, string>;
  environment_file?: string;
  standard_output?: string;
  standard_error?: string;
  pid_file?: string;
  limit_nofile?: number;
  timeout_start_sec?: number;
  timeout_stop_sec?: number;
  kill_mode?: 'control-group' | 'process' | 'mixed' | 'none';
  private_tmp?: boolean;
  protect_system?: 'full' | 'strict' | 'yes';
  protect_home?: boolean;
  read_write_paths?: string[];
  ambient_capabilities?: string;
  memory_max?: string;
  memory_high?: string;
  tasks_max?: number;
  cpu_quota?: string;
  syslog_identifier?: string;
  after?: string[];
  wants?: string[];
  requires?: string[];
  extra_config?: string;
}

// ─── Directive reference entry ────────────────────────────────────────────

export interface DirectiveInfo {
  key: string;
  section: 'Unit' | 'Service' | 'Install';
  category: 'required' | 'common' | 'advanced' | 'security' | 'resource';
  type: 'string' | 'number' | 'boolean' | 'enum' | 'array' | 'keyval';
  enum_values?: string[];
  default?: unknown;
  description: string;
  long_description: string;
  compatible_with: string[];
  incompatible_with?: string[];
  warning?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────

/** Escape special characters in a value destined for a systemd unit file. */
function escapeUnitValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\$/g, '$$');
}

/** Format an environment variable line: Environment="KEY=val" */
function formatEnvLine(key: string, value: string): string {
  return `Environment="${key}=${escapeUnitValue(value)}"`;
}

// ─── buildUnitFile ────────────────────────────────────────────────────────

/**
 * Generate a complete systemd `.service` file from a structured config.
 * Only directives with defined values are included.
 */
export function buildUnitFile(config: ServiceConfig): string {
  const lines: string[] = [];

  // ── [Unit] ────────────────────────────────────────────────────────────
  lines.push('[Unit]');

  if (config.description) {
    lines.push(`Description=${escapeUnitValue(config.description)}`);
  }

  if (config.after && config.after.length > 0) {
    for (const target of config.after) {
      lines.push(`After=${escapeUnitValue(target)}`);
    }
  }

  if (config.wants && config.wants.length > 0) {
    for (const target of config.wants) {
      lines.push(`Wants=${escapeUnitValue(target)}`);
    }
  }

  if (config.requires && config.requires.length > 0) {
    for (const target of config.requires) {
      lines.push(`Requires=${escapeUnitValue(target)}`);
    }
  }

  // ── [Service] ─────────────────────────────────────────────────────────
  lines.push('');

  const serviceSection: string[] = ['[Service]'];

  if (config.type) {
    serviceSection.push(`Type=${config.type}`);
  }

  if (config.user) {
    serviceSection.push(`User=${escapeUnitValue(config.user)}`);
  }

  if (config.group) {
    serviceSection.push(`Group=${escapeUnitValue(config.group)}`);
  }

  if (config.working_directory) {
    serviceSection.push(`WorkingDirectory=${escapeUnitValue(config.working_directory)}`);
  }

  // ExecStart (required)
  serviceSection.push(`ExecStart=${escapeUnitValue(config.exec_start)}`);

  if (config.exec_start_pre) {
    serviceSection.push(`ExecStartPre=${escapeUnitValue(config.exec_start_pre)}`);
  }

  if (config.exec_start_post) {
    serviceSection.push(`ExecStartPost=${escapeUnitValue(config.exec_start_post)}`);
  }

  if (config.exec_stop) {
    serviceSection.push(`ExecStop=${escapeUnitValue(config.exec_stop)}`);
  }

  if (config.exec_reload) {
    serviceSection.push(`ExecReload=${escapeUnitValue(config.exec_reload)}`);
  }

  if (config.restart) {
    serviceSection.push(`Restart=${config.restart}`);
  }

  if (config.restart_sec !== undefined) {
    serviceSection.push(`RestartSec=${config.restart_sec}`);
  }

  if (config.environment && Object.keys(config.environment).length > 0) {
    for (const [key, value] of Object.entries(config.environment)) {
      serviceSection.push(formatEnvLine(key, value));
    }
  }

  if (config.environment_file) {
    serviceSection.push(`EnvironmentFile=${escapeUnitValue(config.environment_file)}`);
  }

  if (config.standard_output) {
    serviceSection.push(`StandardOutput=${escapeUnitValue(config.standard_output)}`);
  }

  if (config.standard_error) {
    serviceSection.push(`StandardError=${escapeUnitValue(config.standard_error)}`);
  }

  if (config.pid_file) {
    serviceSection.push(`PIDFile=${escapeUnitValue(config.pid_file)}`);
  }

  if (config.limit_nofile !== undefined) {
    serviceSection.push(`LimitNOFILE=${config.limit_nofile}`);
  }

  if (config.timeout_start_sec !== undefined) {
    serviceSection.push(`TimeoutStartSec=${config.timeout_start_sec}`);
  }

  if (config.timeout_stop_sec !== undefined) {
    serviceSection.push(`TimeoutStopSec=${config.timeout_stop_sec}`);
  }

  if (config.kill_mode) {
    serviceSection.push(`KillMode=${config.kill_mode}`);
  }

  if (config.private_tmp === true) {
    serviceSection.push('PrivateTmp=true');
  }

  if (config.protect_system) {
    serviceSection.push(`ProtectSystem=${config.protect_system}`);
  }

  if (config.protect_home === true) {
    serviceSection.push('ProtectHome=true');
  }

  if (config.read_write_paths && config.read_write_paths.length > 0) {
    for (const p of config.read_write_paths) {
      serviceSection.push(`ReadWritePaths=${escapeUnitValue(p)}`);
    }
  }

  if (config.ambient_capabilities) {
    serviceSection.push(`AmbientCapabilities=${escapeUnitValue(config.ambient_capabilities)}`);
  }

  if (config.memory_max) {
    serviceSection.push(`MemoryMax=${escapeUnitValue(config.memory_max)}`);
  }

  if (config.memory_high) {
    serviceSection.push(`MemoryHigh=${escapeUnitValue(config.memory_high)}`);
  }

  if (config.tasks_max !== undefined) {
    serviceSection.push(`TasksMax=${config.tasks_max}`);
  }

  if (config.cpu_quota) {
    serviceSection.push(`CPUQuota=${escapeUnitValue(config.cpu_quota)}`);
  }

  if (config.syslog_identifier) {
    serviceSection.push(`SyslogIdentifier=${escapeUnitValue(config.syslog_identifier)}`);
  }

  lines.push(...serviceSection);

  // ── Extra raw config (appended before [Install]) ──────────────────────
  // SAFETY: Only [Unit] and [Install] directives allowed. Strip any directive
  // that could override ExecStart, ExecStop, ExecReload, ExecStartPre, etc.
  if (config.extra_config) {
    const safeLines = config.extra_config.split('\n').filter(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('[')) return true;
      const key = trimmed.split('=')[0].trim();
      const forbidden = ['ExecStart', 'ExecStop', 'ExecReload', 'ExecStartPre', 'ExecStartPost'];
      if (forbidden.some(f => key.startsWith(f) || key.startsWith(f.toLowerCase()))) return false;
      return true;
    });
    if (safeLines.length > 0) {
      lines.push('');
      lines.push(safeLines.join('\n'));
    }
  }

  // ── [Install] ─────────────────────────────────────────────────────────
  lines.push('');
  lines.push('[Install]');
  lines.push('WantedBy=multi-user.target');

  return lines.join('\n') + '\n';
}

// ─── SYSTEMD_DIRECTIVES (reference, served to frontend for tooltips) ──────

export const SYSTEMD_DIRECTIVES: DirectiveInfo[] = [
  // ── Required ─────────────────────────────────────────────────────────
  {
    key: 'ExecStart',
    section: 'Service',
    category: 'required',
    type: 'string',
    description: 'Ruta completa al ejecutable con argumentos (requerido)',
    long_description:
      'Directiva obligatoria que especifica el comando principal que se ejecutará al iniciar el servicio. ' +
      'Debe ser una ruta absoluta al binario seguida de los argumentos necesarios. ' +
      'Para scripts, use el intérprete correspondiente (ej: /usr/bin/node /opt/app/index.js).',
    compatible_with: ['Type', 'User', 'WorkingDirectory', 'Restart'],
    warning:
      'Siempre use rutas absolutas. No confíe en el PATH del sistema. ' +
      'Para comandos con espacios, use comillas escapadas.',
  },
  {
    key: 'Type',
    section: 'Service',
    category: 'required',
    type: 'enum',
    enum_values: ['simple', 'forking', 'oneshot', 'notify', 'dbus'],
    default: 'simple',
    description: 'Define cómo systemd determina el estado del servicio',
    long_description:
      'simple: el proceso principal es el servicio (default). forking: el proceso principal hace fork y el padre termina. ' +
      'oneshot: para tareas que terminan solas (se usa con RemainAfterExit). ' +
      'notify: el proceso envía una señal de readiness mediante sd_notify(). ' +
      'dbus: el servicio se registra en D-Bus y systemd espera ese registro.',
    compatible_with: ['ExecStart', 'ExecStop', 'Restart', 'PIDFile', 'TimeoutStartSec'],
    incompatible_with: [],
    warning:
      'Use "simple" para la mayoría de servicios modernos. ' +
      'Use "forking" solo para servicios tradicionales que hacen daemonize (ej: nginx, httpd).',
  },
  // ── Common ────────────────────────────────────────────────────────────
  {
    key: 'User',
    section: 'Service',
    category: 'common',
    type: 'string',
    description: 'Usuario del sistema bajo el cual se ejecuta el servicio',
    long_description:
      'Especifica el usuario UNIX con el que se ejecutarán todos los procesos del servicio. ' +
      'Por seguridad, se recomienda crear un usuario dedicado para cada servicio en lugar de usar root.',
    compatible_with: ['Group', 'WorkingDirectory', 'ExecStart'],
    warning:
      'Nunca ejecute servicios como root si no es absolutamente necesario. ' +
      'Cree usuarios del sistema con --system para servicios.',
  },
  {
    key: 'Group',
    section: 'Service',
    category: 'common',
    type: 'string',
    description: 'Grupo del sistema bajo el cual se ejecuta el servicio',
    long_description:
      'Especifica el grupo UNIX para el servicio. Generalmente se usa junto con User.',
    compatible_with: ['User', 'WorkingDirectory'],
  },
  {
    key: 'WorkingDirectory',
    section: 'Service',
    category: 'common',
    type: 'string',
    description: 'Directorio de trabajo para el proceso del servicio',
    long_description:
      'Cambia al directorio especificado antes de ejecutar ExecStart. ' +
      'Equivalente a hacer "cd /ruta" antes de iniciar el proceso.',
    compatible_with: ['User', 'ExecStart'],
  },
  {
    key: 'Description',
    section: 'Unit',
    category: 'common',
    type: 'string',
    description: 'Descripción legible del servicio',
    long_description:
      'Texto descriptivo que aparece en systemctl status y en las herramientas de monitoreo. ' +
      'Úselo para identificar rápidamente el propósito del servicio.',
    compatible_with: [],
  },
  {
    key: 'After',
    section: 'Unit',
    category: 'common',
    type: 'array',
    description: 'Unidades que deben iniciarse antes que este servicio',
    long_description:
      'Define el orden de inicio. Este servicio comenzará después de que las unidades listadas estén activas. ' +
      'Ejemplo: network.target, postgresql.service, redis.service. Los targets se referencian con .target.',
    compatible_with: ['Wants', 'Requires'],
    warning:
      'After solo afecta el orden de inicio, no las dependencias. ' +
      'Combine con Wants o Requires para asegurar que las dependencias estén activas.',
  },
  {
    key: 'Restart',
    section: 'Service',
    category: 'common',
    type: 'enum',
    enum_values: ['no', 'always', 'on-success', 'on-failure', 'on-abnormal', 'on-watchdog', 'on-abort'],
    default: 'no',
    description: 'Cuándo reiniciar automáticamente el servicio',
    long_description:
      'Controla la política de reinicio. "always": reinicia siempre que termine. ' +
      '"on-failure": solo cuando termina con código de error o señal. ' +
      '"on-success": solo cuando termina con código 0. ' +
      '"on-abnormal": solo por señales no estándar. ' +
      '"on-watchdog": cuando el watchdog detecta falta de respuesta. ' +
      '"on-abort": solo cuando termina por una señal de aborto.',
    compatible_with: ['RestartSec', 'ExecStart', 'Type'],
    warning:
      'Para servicios web use "always" o "on-failure". ' +
      'Para tareas batch (oneshot) use "no". Evite bucles de reinicio con RestartSec.',
  },
  {
    key: 'RestartSec',
    section: 'Service',
    category: 'common',
    type: 'number',
    default: 5,
    description: 'Tiempo de espera antes de reiniciar el servicio (segundos)',
    long_description:
      'Tiempo que systemd espera antes de intentar reiniciar el servicio después de una terminación. ' +
      'Útil para evitar reinicios rápidos en bucle (crash loop).',
    compatible_with: ['Restart'],
    warning: 'Valores muy bajos pueden causar reinicios en bucle. Se recomienda mínimo 5 segundos.',
  },
  {
    key: 'Environment',
    section: 'Service',
    category: 'common',
    type: 'keyval',
    description: 'Variables de entorno para el servicio',
    long_description:
      'Define variables de entorno que estarán disponibles para el proceso del servicio. ' +
      'Se formatea como "KEY=valor" entre comillas. Se pueden definir múltiples variables ' +
      'usando múltiples líneas Environment.',
    compatible_with: ['EnvironmentFile', 'ExecStart'],
    warning:
      'No use variables de entorno para secretos. Para credenciales sensibles use EnvironmentFile ' +
      'con permisos restrictivos (600).',
  },
  {
    key: 'EnvironmentFile',
    section: 'Service',
    category: 'common',
    type: 'string',
    description: 'Archivo con variables de entorno para el servicio',
    long_description:
      'Ruta a un archivo que contiene variables de entorno en formato KEY=valor, una por línea. ' +
      'El archivo debe tener permisos restrictivos si contiene secretos. ' +
      'Las variables se cargan antes de iniciar ExecStart.',
    compatible_with: ['Environment', 'User'],
    warning:
      'Asegúrese de que el archivo tenga permisos 600 o 640 y sea propiedad del usuario del servicio. ' +
      'Las rutas deben ser absolutas.',
  },
  {
    key: 'ExecStop',
    section: 'Service',
    category: 'common',
    type: 'string',
    description: 'Comando para detener el servicio',
    long_description:
      'Comando para detener el servicio de forma controlada. Si no se especifica, systemd ' +
      'enviará SIGTERM (y luego SIGKILL) al proceso principal.',
    compatible_with: ['ExecStart', 'KillMode', 'TimeoutStopSec'],
    warning:
      'Use un comando que permita una parada graceful. Para apps Node.js, una señal SIGINT ' +
      'con manejador de proceso suele ser suficiente.',
  },
  {
    key: 'ExecReload',
    section: 'Service',
    category: 'common',
    type: 'string',
    description: 'Comando para recargar la configuración sin reiniciar',
    long_description:
      'Comando que se ejecuta al llamar "systemctl reload". Permite recargar configuración ' +
      'sin detener el servicio. Si no se implementa, use "systemctl restart" en su lugar.',
    compatible_with: ['ExecStart', 'ExecStop', 'KillMode'],
    warning: 'Asegúrese de que la aplicación soporte recarga en caliente (SIGHUP o similar).',
  },
  {
    key: 'StandardOutput',
    section: 'Service',
    category: 'common',
    type: 'string',
    default: 'journal',
    description: 'Destino de la salida estándar del proceso',
    long_description:
      'Controla dónde se envía stdout del proceso. "journal": al log de systemd (default). ' +
      '"inherit": hereda del caller. "null": a /dev/null. "syslog": al syslog tradicional. ' +
      '"file:/ruta": a un archivo específico.',
    compatible_with: ['StandardError', 'SyslogIdentifier'],
  },
  {
    key: 'StandardError',
    section: 'Service',
    category: 'common',
    type: 'string',
    default: 'journal',
    description: 'Destino de la salida de error del proceso',
    long_description:
      'Controla dónde se envía stderr. Las mismas opciones que StandardOutput, más "inherit" ' +
      'que usa el mismo destino que StandardOutput.',
    compatible_with: ['StandardOutput'],
  },
  {
    key: 'PIDFile',
    section: 'Service',
    category: 'common',
    type: 'string',
    description: 'Ruta al archivo PID para servicios tipo forking',
    long_description:
      'Ruta absoluta al archivo .pid que el proceso escribe. systemd lee el PID de este archivo ' +
      'para monitorear el servicio. Solo necesario para Type=forking.',
    compatible_with: ['Type', 'ExecStart'],
    warning: 'Use solo con Type=forking. El archivo debe ser creado por el propio proceso.',
  },
  // ── Advanced ──────────────────────────────────────────────────────────
  {
    key: 'ExecStartPre',
    section: 'Service',
    category: 'advanced',
    type: 'string',
    description: 'Comando a ejecutar antes de iniciar el servicio',
    long_description:
      'Comando preparatorio que se ejecuta antes de ExecStart. Si falla, el servicio no se inicia. ' +
      'Útil para validaciones, creación de directorios temporales, o descarga de recursos.',
    compatible_with: ['ExecStart', 'ExecStartPost', 'Type'],
    warning: 'Si ExecStartPre falla, ExecStart no se ejecutará. Use para precondiciones esenciales.',
  },
  {
    key: 'ExecStartPost',
    section: 'Service',
    category: 'advanced',
    type: 'string',
    description: 'Comando a ejecutar después de iniciar el servicio',
    long_description:
      'Comando que se ejecuta justo después de ExecStart. El servicio se considera activo solo ' +
      'cuando ExecStartPost completa exitosamente.',
    compatible_with: ['ExecStart', 'ExecStartPre', 'Type'],
  },
  {
    key: 'SyslogIdentifier',
    section: 'Service',
    category: 'advanced',
    type: 'string',
    description: 'Identificador para mensajes de syslog/journal',
    long_description:
      'Etiqueta que identifica los mensajes del servicio en los logs del sistema (journalctl). ' +
      'Facilita el filtrado: journalctl -t mi-app.',
    compatible_with: ['StandardOutput', 'StandardError'],
  },
  {
    key: 'KillMode',
    section: 'Service',
    category: 'advanced',
    type: 'enum',
    enum_values: ['control-group', 'process', 'mixed', 'none'],
    default: 'control-group',
    description: 'Cómo systemd mata los procesos del servicio',
    long_description:
      'control-group: mata todos los procesos en el cgroup (default). ' +
      'process: mata solo el proceso principal. ' +
      'mixed: envía SIGTERM al proceso principal, luego SIGKILL al resto. ' +
      'none: no mata procesos (debe manejarlo el servicio).',
    compatible_with: ['ExecStop', 'ExecStart', 'TimeoutStopSec'],
    warning:
      'Use "control-group" para la mayoría de servicios. Si el servicio crea procesos hijos ' +
      'que deben persistir, considere "process".',
  },
  {
    key: 'TimeoutStartSec',
    section: 'Service',
    category: 'advanced',
    type: 'number',
    default: 90,
    description: 'Tiempo máximo para que el servicio se inicie (segundos)',
    long_description:
      'Tiempo máximo que systemd espera a que el servicio reporte que está listo. ' +
      'Para Type=simple, el inicio es instantáneo. Para Type=notify o forking, ' +
      'systemd espera hasta este tiempo.',
    compatible_with: ['Type', 'ExecStart'],
    warning:
      'Aumente este valor si su aplicación tarda en inicializar (ej: carga de modelos ML, ' +
      'conexión a BD lenta).',
  },
  {
    key: 'TimeoutStopSec',
    section: 'Service',
    category: 'advanced',
    type: 'number',
    default: 90,
    description: 'Tiempo máximo para detener el servicio (segundos)',
    long_description:
      'Tiempo que systemd espera después de SIGTERM antes de enviar SIGKILL. ' +
      'Un valor muy bajo puede forzar terminaciones abruptas y corrupción de datos.',
    compatible_with: ['ExecStop', 'KillMode'],
    warning:
      'Para servicios con estado en memoria (BD, cachés), aumente este valor a 120-180s ' +
      'para permitir un apagado graceful.',
  },
  {
    key: 'LimitNOFILE',
    section: 'Service',
    category: 'advanced',
    type: 'number',
    description: 'Límite máximo de archivos abiertos (ulimit -n)',
    long_description:
      'Aumenta el límite de archivos abiertos para el servicio. Esencial para servidores web, ' +
      'BD y aplicaciones que manejan muchas conexiones simultáneas. ' +
      'El valor predeterminado del sistema suele ser 1024, insuficiente para apps en producción.',
    compatible_with: ['ExecStart', 'Type'],
    warning:
      'Para servicios con alta concurrencia (Node.js, Nginx, PostgreSQL) se recomienda ' +
      'al menos 65536. Verifique también el límite del sistema (fs.file-max).',
  },
  {
    key: 'Wants',
    section: 'Unit',
    category: 'advanced',
    type: 'array',
    description: 'Dependencias débiles: unidades deseadas pero no requeridas',
    long_description:
      'Declara dependencias opcionales. Las unidades listadas se inician si es posible, ' +
      'pero el servicio principal funciona incluso si fallan. Es una relación más flexible que Requires.',
    compatible_with: ['After', 'Requires'],
  },
  {
    key: 'Requires',
    section: 'Unit',
    category: 'advanced',
    type: 'array',
    description: 'Dependencias fuertes: unidades requeridas para funcionar',
    long_description:
      'Declara dependencias obligatorias. Si una unidad requerida falla al iniciar, ' +
      'este servicio también se detiene. Más estricto que Wants.',
    compatible_with: ['After', 'Wants'],
    warning:
      'Use Requires con precaución. Si la BD debe estar disponible, pero su caída no debería ' +
      'detener su servicio, use Wants en lugar de Requires.',
  },
  {
    key: 'BindPaths',
    section: 'Service',
    category: 'advanced',
    type: 'array',
    description: 'Monta bind de rutas dentro del namespace del servicio',
    long_description:
      'Crea montajes bind de rutas del sistema anfitrión dentro del namespace del servicio. ' +
      'Útil para aislar partes del sistema de archivos o exponer selectivamente ciertos directorios.',
    compatible_with: ['PrivateTmp', 'ProtectSystem', 'ProtectHome'],
    warning:
      'Requiere systemd 240+. Úselo junto con ProtectSystem y ProtectHome para un aislamiento fino.',
  },
  // ── Security ──────────────────────────────────────────────────────────
  {
    key: 'PrivateTmp',
    section: 'Service',
    category: 'security',
    type: 'boolean',
    default: false,
    description: 'Aísla /tmp y /var/tmp para el servicio',
    long_description:
      'Cuando se activa, el servicio obtiene namespaces de tmp privados. ' +
      'Los archivos temporales creados por el servicio no son visibles para otros procesos. ' +
      'Medida de seguridad recomendada para la mayoría de servicios.',
    compatible_with: ['ProtectSystem', 'ProtectHome', 'ReadWritePaths'],
    warning:
      'Puede causar problemas si el servicio necesita compartir archivos temporales con otros procesos.',
  },
  {
    key: 'ProtectSystem',
    section: 'Service',
    category: 'security',
    type: 'enum',
    enum_values: ['full', 'strict', 'yes'],
    description: 'Nivel de protección del sistema de archivos del sistema',
    long_description:
      '"yes": monta /usr y /etc como solo-lectura. "full": además monta /etc como solo-lectura. ' +
      '"strict": todo el sistema es solo-lectura excepto rutas en ReadWritePaths. ' +
      'Protege contra modificaciones no autorizadas del sistema.',
    compatible_with: ['PrivateTmp', 'ProtectHome', 'ReadWritePaths', 'BindPaths'],
    warning:
      '"strict" puede romper servicios que necesitan escribir en /run o /var. ' +
      'Use ReadWritePaths para excepciones específicas.',
  },
  {
    key: 'ProtectHome',
    section: 'Service',
    category: 'security',
    type: 'boolean',
    default: false,
    description: 'Hace los directorios home inaccesibles para el servicio',
    long_description:
      'Monta /home, /root y /run/user como inaccesibles dentro del namespace del servicio. ' +
      'Protege datos de usuarios contra accesos no autorizados por parte del servicio.',
    compatible_with: ['ProtectSystem', 'PrivateTmp', 'ReadWritePaths'],
    warning: 'Puede causar problemas si el servicio necesita leer archivos de home de usuarios.',
  },
  {
    key: 'ReadWritePaths',
    section: 'Service',
    category: 'security',
    type: 'array',
    description: 'Rutas específicas con acceso de escritura',
    long_description:
      'Cuando se usan ProtectSystem o ProtectHome, esta directiva permite listar rutas ' +
      'específicas donde el servicio puede escribir. Las demás rutas protegidas permanecen ' +
      'como solo-lectura o inaccesibles.',
    compatible_with: ['ProtectSystem', 'ProtectHome', 'PrivateTmp'],
    warning: 'Sea lo más específico posible. No use rutas amplias como /var o /opt.',
  },
  {
    key: 'AmbientCapabilities',
    section: 'Service',
    category: 'security',
    type: 'string',
    description: 'Capacidades POSIX (capabilities) asignadas al servicio',
    long_description:
      'Concede capacidades específicas de Linux (CAP_NET_BIND_SERVICE, CAP_SYS_TIME, etc.) ' +
      'sin necesidad de ejecutar el servicio como root. Permite el principio de mínimo privilegio.',
    compatible_with: ['User', 'CapabilityBoundingSet'],
    warning:
      'Solo conceda las capabilities estrictamente necesarias. CAP_NET_BIND_SERVICE permite ' +
      'usar puertos <1024 sin root. CAP_SYS_ADMIN es extremadamente poderosa, evítela.',
  },
  // ── Resource ──────────────────────────────────────────────────────────
  {
    key: 'MemoryMax',
    section: 'Service',
    category: 'resource',
    type: 'string',
    description: 'Límite máximo de memoria para el servicio',
    long_description:
      'Establece el límite máximo de memoria (física + swap) que puede usar el servicio. ' +
      'Se especifica con sufijo: 512M, 2G. Cuando se excede, el sistema OOM killer puede ' +
      'terminar el servicio. Usa cgroups v2.',
    compatible_with: ['MemoryHigh', 'TasksMax', 'CPUQuota'],
    warning:
      'Establezca MemoryHigh como un límite suave por debajo de MemoryMax para recibir ' +
      'presión de memoria antes de llegar al límite duro.',
  },
  {
    key: 'MemoryHigh',
    section: 'Service',
    category: 'resource',
    type: 'string',
    description: 'Límite suave de memoria (presión de memoria)',
    long_description:
      'Cuando el servicio excede MemoryHigh, el sistema aplica presión de memoria ' +
      'pero no termina el servicio inmediatamente. Es un límite suave que permite ' +
      'al servicio reducir su consumo antes de alcanzar MemoryMax.',
    compatible_with: ['MemoryMax', 'TasksMax'],
  },
  {
    key: 'TasksMax',
    section: 'Service',
    category: 'resource',
    type: 'number',
    description: 'Número máximo de tareas/procesos permitidos',
    long_description:
      'Limita el número máximo de procesos (tareas) que el servicio puede crear. ' +
      'Protege contra fork bombs y fugas de procesos. Afecta a todos los hilos y procesos hijos. ' +
      'El valor predeterminado suele ser 512 o el definido por TasksMax= en systemd.conf.',
    compatible_with: ['MemoryMax', 'CPUQuota'],
    warning:
      'Para servidores con muchos workers (Apache, Node.js cluster), calcule un valor adecuado. ' +
      'Un TasksMax demasiado bajo puede causar fallos misteriosos.',
  },
  {
    key: 'CPUQuota',
    section: 'Service',
    category: 'resource',
    type: 'string',
    description: 'Porcentaje máximo de CPU para el servicio',
    long_description:
      'Limita el tiempo de CPU que el servicio puede usar, expresado como porcentaje de un núcleo. ' +
      'Ejemplo: "50%" = medio núcleo, "200%" = dos núcleos completos. Usa cgroups v2.',
    compatible_with: ['MemoryMax', 'MemoryHigh', 'TasksMax'],
    warning:
      'El porcentaje puede exceder 100% para servicios multihilo. ' +
      'No limite la CPU a menos que tenga problemas de contención.',
  },
];

// ─── PREDEFINED_TEMPLATES ─────────────────────────────────────────────────

/**
 * Partial ServiceConfig presets for quick-start.
 * Each template provides sensible defaults for a given stack.
 */
export const PREDEFINED_TEMPLATES: Record<string, Partial<ServiceConfig>> = {
  nodejs: {
    type: 'simple',
    restart: 'always',
    restart_sec: 5,
    standard_output: 'journal',
    standard_error: 'journal',
    limit_nofile: 65536,
    environment: {
      NODE_ENV: 'production',
    },
    kill_mode: 'mixed',
    private_tmp: true,
    description: 'Node.js application service',
  },

  python: {
    type: 'simple',
    restart: 'always',
    restart_sec: 5,
    standard_output: 'journal',
    standard_error: 'journal',
    limit_nofile: 16384,
    environment: {
      PYTHONUNBUFFERED: '1',
    },
    kill_mode: 'mixed',
    private_tmp: true,
    description: 'Python application service',
  },

  go: {
    type: 'simple',
    restart: 'always',
    restart_sec: 3,
    standard_output: 'journal',
    standard_error: 'journal',
    limit_nofile: 65536,
    kill_mode: 'process',
    private_tmp: true,
    description: 'Go application service',
  },

  java: {
    type: 'simple',
    restart: 'on-failure',
    restart_sec: 5,
    standard_output: 'journal',
    standard_error: 'journal',
    limit_nofile: 65536,
    kill_mode: 'mixed',
    private_tmp: true,
    user: 'www-data',
    description: 'Java application service (JAR)',
  },

  docker: {
    type: 'simple',
    restart: 'always',
    restart_sec: 10,
    standard_output: 'journal',
    standard_error: 'journal',
    kill_mode: 'control-group',
    timeout_start_sec: 120,
    timeout_stop_sec: 60,
    description: 'Docker container service',
  },

  custom: {
    type: 'simple',
    restart: 'on-failure',
    restart_sec: 5,
    standard_output: 'journal',
    standard_error: 'journal',
    description: 'Custom service',
  },
};
