import { parseDocument } from 'yaml'
import { localized, type LocalizedText } from './locales'
import { inspectSecurity, type DeclaredPort, type Finding } from './security'

type Mapping = Record<string, unknown>

export interface Dependency {
  name: string
  condition?: string
}

export interface Mount {
  type: string
  source?: string
  target: string
  options?: string
}

export interface Service {
  name: string
  image?: string
  build?: string
  ports: string[]
  exposedPorts: string[]
  dependencies: Dependency[]
  networks: string[]
  networkMode?: string
  mounts: Mount[]
  findings: Finding[]
}

export interface ComposeModel {
  services: Service[]
  networks: string[]
  volumes: string[]
  warnings: LocalizedText[]
}

const isMapping = (value: unknown): value is Mapping =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const asText = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : undefined

function referenceNames(value: unknown): string[] {
  if (isMapping(value)) return Object.keys(value)
  if (Array.isArray(value)) return value.filter((name): name is string => typeof name === 'string')
  return []
}

function portBinding(host: string | undefined): DeclaredPort['binding'] {
  if (!host) return 'default'
  if (host.includes('$')) return undefined
  const ip = host.replace(/^\[|\]$/g, '')
  if (ip === '0.0.0.0' || ip === '::' || /^(?:0{1,4}:){7}0{1,4}$/.test(ip)) return 'wildcard'
  return 'specific'
}

function parsePort(value: unknown): DeclaredPort | undefined {
  if (isMapping(value)) {
    const target = asText(value.target)
    if (!target) return undefined
    const published = asText(value.published)
    const host = asText(value.host_ip)
    const address = host?.includes(':') && !host.startsWith('[') && !host.includes('${') ? `[${host}]` : host
    const targetLabel = published ? `${published} → ${target}` : target
    const protocol = asText(value.protocol)
    const label = [address, targetLabel + (protocol ? `/${protocol}` : ''), asText(value.name), asText(value.mode), asText(value.app_protocol)]
      .filter(Boolean).join(' · ')
    return { label, binding: value.host_ip == null || host !== undefined ? portBinding(host) : undefined }
  }
  const label = asText(value)
  if (label === undefined) return undefined
  const parts = splitShortSyntax(label, 'port')
  // An expression supplying the whole entry may include its own host address.
  if (parts.length === 1 && label.includes('$')) return { label }
  const target = parts.at(-1) ?? ''
  const validTarget = /^(?:\d+(?:-\d+)?|\$\{.+\})(?:\/(?:tcp|udp|sctp))?$/.test(target)
  const host = parts.length === 3 ? parts[0] : undefined
  return { label, binding: validTarget && parts.length <= 3 ? portBinding(host) : undefined }
}

// Ignore internal colons in substitutions, IPv6 addresses, and Windows drive prefixes.
function splitShortSyntax(value: string, kind: 'port' | 'mount'): string[] {
  const parts: string[] = []
  let start = 0
  let interpolationDepth = 0
  let inAddress = false
  for (let index = 0; index < value.length; index += 1) {
    if (value.startsWith('${', index)) interpolationDepth += 1
    if (value[index] === '}') interpolationDepth = Math.max(0, interpolationDepth - 1)
    if (interpolationDepth > 0) continue
    if (kind === 'port' && value[index] === '[') inAddress = true
    if (kind === 'port' && value[index] === ']') inAddress = false
    if (value[index] !== ':' || inAddress) continue
    const drive = kind === 'mount' && /^[a-z]$/i.test(value.slice(start, index)) && /^[\\/]/.test(value[index + 1] ?? '')
    if (drive) continue
    parts.push(value.slice(start, index))
    start = index + 1
  }
  parts.push(value.slice(start))
  return parts
}

function parseMount(value: unknown): Mount | undefined {
  if (typeof value === 'string') {
    const [first, target, options] = splitShortSyntax(value, 'mount')
    if (target === undefined) return { type: 'anonymous', target: first }
    const type = /^(?:[./~\\]|[a-z]:[\\/])/i.test(first) ? 'bind' : first.includes('${') ? 'unresolved' : 'volume'
    return { type, source: first, target, options }
  }
  if (!isMapping(value)) return undefined
  const target = asText(value.target)
  if (!target) return undefined
  const source = asText(value.source)
  const type = asText(value.type) ?? 'volume'
  return { type: type === 'volume' && !source ? 'anonymous' : type, source, target, options: value.read_only === true ? 'ro' : undefined }
}

function readEntries<T>(value: unknown, label: string, warnings: LocalizedText[], read: (entry: unknown) => T | undefined): T[] {
  if (value == null) return []
  if (!Array.isArray(value)) {
    warnings.push(localized((copy) => copy.listWarning(label)))
    return []
  }
  return value.flatMap((entry, index) => {
    const result = read(entry)
    if (result !== undefined) return [result]
    warnings.push(localized((copy) => copy.entryWarning(label, index + 1)))
    return []
  })
}

export class ComposeError extends Error {
  constructor(public readonly translation: LocalizedText, options?: ErrorOptions) {
    super(translation.en, options)
  }
}

export function parseCompose(source: string): ComposeModel {
  const doc = parseDocument(source, { merge: true })
  if (doc.errors.length) {
    const { message } = doc.errors[0]
    throw new ComposeError(localized((copy) => copy.invalidYaml(message.split('\n')[0])))
  }

  let root: unknown
  try {
    root = doc.toJS({ maxAliasCount: 100 })
  } catch (error) {
    throw new ComposeError(localized((copy) => copy.unreadableYaml), { cause: error })
  }
  if (!isMapping(root) || !Object.hasOwn(root, 'services')) throw new ComposeError(localized((copy) => copy.noServices))
  if (!isMapping(root.services)) throw new ComposeError(localized((copy) => copy.malformedServices))
  const entries = Object.entries(root.services)
  if (!entries.length) throw new ComposeError(localized((copy) => copy.emptyServices))

  const warnings = doc.warnings.map(({ message }) => localized((copy) => copy.yamlWarning(message.split('\n')[0])))
  if (Object.hasOwn(root, 'include')) warnings.push(localized((copy) => copy.includeWarning))
  for (const key of ['networks', 'volumes']) {
    if (root[key] != null && !isMapping(root[key])) warnings.push(localized((copy) => copy.mappingWarning(key)))
  }
  const networks = new Set(isMapping(root.networks) ? Object.keys(root.networks) : [])
  const volumes = new Set(isMapping(root.volumes) ? Object.keys(root.volumes) : [])
  const serviceNames = new Set(entries.map(([name]) => name))

  const services = entries.map(([name, value]): Service => {
    if (!isMapping(value)) throw new ComposeError(localized((copy) => copy.serviceMapping(name)))
    for (const directive of ['extends', 'links', 'external_links', 'volumes_from', 'ipc', 'pid', 'profiles']) {
      if (!Object.hasOwn(value, directive)) continue
      if ((directive === 'ipc' || directive === 'pid') && !asText(value[directive])?.startsWith('service:')) continue
      warnings.push(localized((copy) => copy.directiveWarning(name, directive)))
    }
    if (isMapping(value.build) && Object.hasOwn(value.build, 'additional_contexts')) {
      warnings.push(localized((copy) => copy.directiveWarning(name, 'build.additional_contexts')))
    }

    for (const key of ['depends_on', 'networks']) {
      const field = value[key]
      if (field != null && !isMapping(field) && (!Array.isArray(field) || field.some((item) => typeof item !== 'string'))) {
        warnings.push(localized((copy) => copy.referenceListWarning(name, key)))
      }
    }
    const dependencies = referenceNames(value.depends_on).map((dependency) => {
      const options = isMapping(value.depends_on) ? value.depends_on[dependency] : undefined
      if (!serviceNames.has(dependency)) warnings.push(localized((copy) => copy.undefinedDependency(name, dependency)))
      return { name: dependency, condition: isMapping(options) ? asText(options.condition) : undefined }
    })

    const networkMode = asText(value.network_mode)
    let serviceNetworks = referenceNames(value.networks)
    if (networkMode) {
      if (value.networks != null) warnings.push(localized((copy) => copy.networkConflict(name)))
      if (networkMode.startsWith('service:') && !serviceNames.has(networkMode.slice(8))) {
        warnings.push(localized((copy) => copy.unknownModeService(name, networkMode.slice(8))))
      }
      if (!['host', 'none', 'bridge'].includes(networkMode) && !networkMode.startsWith('service:')) {
        warnings.push(localized((copy) => copy.unresolvedMode(name, networkMode)))
      }
      serviceNetworks = []
    } else if (value.networks == null || (Array.isArray(value.networks) && !value.networks.length)
      || (isMapping(value.networks) && !Object.keys(value.networks).length)) {
      serviceNetworks = ['default']
    }
    for (const network of serviceNetworks) {
      if (network === 'default') networks.add(network)
      if (!networks.has(network)) warnings.push(localized((copy) => copy.undefinedNetwork(name, network)))
    }

    const mounts = readEntries(value.volumes, `${name}: volumes`, warnings, parseMount)
    for (const mount of mounts) {
      if (mount.type === 'unresolved') warnings.push(localized((copy) => copy.unresolvedMount(name, mount.source ?? '')))
      if (mount.type === 'volume' && mount.source && !volumes.has(mount.source)) {
        warnings.push(localized((copy) => copy.undefinedVolume(name, mount.source ?? '')))
      }
    }
    const ports = readEntries(value.ports, `${name}: ports`, warnings, parsePort)
    return {
      name,
      image: asText(value.image),
      build: isMapping(value.build) ? asText(value.build.context) ?? '.' : asText(value.build),
      ports: ports.map(({ label }) => label),
      exposedPorts: readEntries(value.expose, `${name}: expose`, warnings, asText),
      dependencies,
      networks: [...new Set(serviceNetworks)],
      networkMode,
      mounts,
      findings: inspectSecurity(value, ports, mounts),
    }
  })

  return { services, networks: [...networks], volumes: [...volumes], warnings }
}
