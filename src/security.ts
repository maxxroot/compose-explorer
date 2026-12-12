import type { Mount } from './compose'

export type Severity = 'high' | 'review'

const severity = {
  privileged: 'high',
  dockerSocket: 'high',
  hostBindWrite: 'high',
  hostBindRead: 'review',
  hostNetwork: 'review',
  hostPid: 'high',
  hostIpc: 'review',
  unconfined: 'high',
  addedCapability: 'review',
  powerfulCapability: 'high',
  hostDevices: 'review',
  rootUser: 'review',
  wildcardPort: 'review',
} as const satisfies Record<string, Severity>

export type SecurityRule = keyof typeof severity

export interface Finding {
  rule: SecurityRule
  severity: Severity
  evidence: string
}

export interface DeclaredPort {
  label: string
  binding?: 'default' | 'wildcard' | 'specific'
}

const powerfulCapabilities = new Set([
  'ALL', 'SYS_ADMIN', 'SYS_MODULE', 'SYS_PTRACE', 'SYS_RAWIO', 'DAC_READ_SEARCH',
])
const sensitiveDirectories = [
  '/bin', '/boot', '/dev', '/etc', '/home', '/lib', '/lib64', '/proc',
  '/root', '/run', '/sbin', '/sys', '/usr', '/var/lib/docker', '/var/run',
]

function includesSensitivePath(source: string): boolean {
  return source === '/' || sensitiveDirectories.some((path) =>
    source === path || source.startsWith(`${path}/`) || path.startsWith(`${source}/`),
  )
}

function normalizeAbsolutePath(path: string): string | undefined {
  if (!path.startsWith('/') || path.includes('$')) return undefined
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return `/${parts.join('/')}`
}

export function inspectSecurity(service: Record<string, unknown>, ports: DeclaredPort[], mounts: Mount[]): Finding[] {
  const findings = new Map<string, Finding>()
  function add(rule: SecurityRule, evidence: string) {
    findings.set(JSON.stringify([rule, evidence]), { rule, evidence, severity: severity[rule] })
  }

  if (service.privileged === true) add('privileged', 'privileged: true')
  if (service.network_mode === 'host') add('hostNetwork', 'network_mode: host')
  if (service.pid === 'host') add('hostPid', 'pid: host')
  if (service.ipc === 'host') add('hostIpc', 'ipc: host')

  const user = service.user
  if (typeof user === 'string' || typeof user === 'number') {
    if (/^(?:root|0+)(?::|$)/.test(String(user))) add('rootUser', `user: ${user}`)
  }

  if (Array.isArray(service.cap_add)) {
    for (const value of service.cap_add) {
      if (typeof value !== 'string' || !/^[a-z_]+$/i.test(value)) continue
      const capability = value.toUpperCase().replace(/^CAP_/, '')
      add(powerfulCapabilities.has(capability) ? 'powerfulCapability' : 'addedCapability', `cap_add: ${value}`)
    }
  }

  if (Array.isArray(service.security_opt)) {
    for (const value of service.security_opt) {
      if (typeof value !== 'string') continue
      if (/^(?:seccomp|apparmor)[:=]unconfined$|^label[:=]disable$/i.test(value.trim())) {
        add('unconfined', `security_opt: ${value}`)
      }
    }
  }

  if (Array.isArray(service.devices) && service.devices.length > 0) add('hostDevices', 'devices')

  for (const mount of mounts) {
    if (mount.type !== 'bind' || !mount.source) continue
    const absolute = normalizeAbsolutePath(mount.source)
    const source = absolute ?? mount.source
    const evidence = `${mount.source} → ${mount.target}${mount.options ? ` (${mount.options})` : ''}`
    if (/(?:^|[\\/])docker\.sock$/i.test(source) || /^\\\\\.\\pipe\\docker_engine$/i.test(source)) {
      add('dockerSocket', evidence)
      continue
    }
    if (absolute && includesSensitivePath(absolute)) {
      add(mount.options?.split(',').includes('ro') ? 'hostBindRead' : 'hostBindWrite', evidence)
    }
  }

  // Compose does not support published port mappings with host networking.
  if (service.network_mode !== 'host') {
    for (const port of ports) {
      if (port.binding === 'default' || port.binding === 'wildcard') add('wildcardPort', port.label)
    }
  }

  return [...findings.values()].sort((first, second) => Number(second.severity === 'high') - Number(first.severity === 'high'))
}
