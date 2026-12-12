import { parseDocument } from 'yaml'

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
}

export interface ComposeModel {
  services: Service[]
  networks: string[]
  volumes: string[]
  warnings: string[]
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

function portLabel(value: unknown): string | undefined {
  if (!isMapping(value)) return asText(value)
  const target = asText(value.target)
  if (!target) return undefined
  const published = asText(value.published)
  const host = asText(value.host_ip)
  const address = host?.includes(':') && !host.startsWith('[') && !host.includes('${') ? `[${host}]` : host
  const binding = published ? `${published} → ${target}` : target
  return [address, binding + (value.protocol ? `/${asText(value.protocol) ?? ''}` : ''), asText(value.name), asText(value.mode), asText(value.app_protocol)]
    .filter(Boolean).join(' · ')
}

// Colons inside Compose substitutions and Windows drive prefixes belong to the path.
function mountParts(value: string): string[] {
  const parts: string[] = []
  let start = 0
  let interpolationDepth = 0
  for (let index = 0; index < value.length; index += 1) {
    if (value.startsWith('${', index)) interpolationDepth += 1
    if (value[index] === '}') interpolationDepth = Math.max(0, interpolationDepth - 1)
    if (value[index] !== ':' || interpolationDepth > 0) continue
    const drive = /^[a-z]$/i.test(value.slice(start, index)) && /^[\\/]/.test(value[index + 1] ?? '')
    if (drive) continue
    parts.push(value.slice(start, index))
    start = index + 1
  }
  parts.push(value.slice(start))
  return parts
}

function parseMount(value: unknown): Mount | undefined {
  if (typeof value === 'string') {
    const [first, target, options] = mountParts(value)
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

function readEntries<T>(value: unknown, label: string, warnings: string[], read: (entry: unknown) => T | undefined): T[] {
  if (value == null) return []
  if (!Array.isArray(value)) {
    warnings.push(`${label} must be a list.`)
    return []
  }
  return value.flatMap((entry, index) => {
    const result = read(entry)
    if (result !== undefined) return [result]
    warnings.push(`${label} contains an unsupported entry at position ${index + 1}.`)
    return []
  })
}

export function parseCompose(source: string): ComposeModel {
  const doc = parseDocument(source, { merge: true })
  if (doc.errors.length) {
    const { message } = doc.errors[0]
    throw new Error(`Invalid YAML: ${message.split('\n')[0]}`)
  }

  let root: unknown
  try {
    root = doc.toJS({ maxAliasCount: 100 })
  } catch (error) {
    throw new Error(`Could not read YAML: ${error instanceof Error ? error.message : 'invalid aliases'}`, { cause: error })
  }
  if (!isMapping(root) || !Object.hasOwn(root, 'services')) throw new Error('The Compose file must contain a services section.')
  if (!isMapping(root.services)) throw new Error('The services section must be a mapping of service names to definitions.')
  const entries = Object.entries(root.services)
  if (!entries.length) throw new Error('The services section is empty.')

  const warnings = doc.warnings.map(({ message }) => message.split('\n')[0])
  if (Object.hasOwn(root, 'include')) warnings.push('include is not resolved. Services and resources from other files may be missing.')
  for (const key of ['networks', 'volumes']) {
    if (root[key] != null && !isMapping(root[key])) warnings.push(`The top-level ${key} section must be a mapping.`)
  }
  const networks = new Set(isMapping(root.networks) ? Object.keys(root.networks) : [])
  const volumes = new Set(isMapping(root.volumes) ? Object.keys(root.volumes) : [])
  const serviceNames = new Set(entries.map(([name]) => name))

  const services = entries.map(([name, value]): Service => {
    if (!isMapping(value)) throw new Error(`Service "${name}" must be a mapping.`)
    for (const directive of ['extends', 'links', 'external_links', 'volumes_from', 'ipc', 'pid', 'profiles']) {
      if (!Object.hasOwn(value, directive)) continue
      if ((directive === 'ipc' || directive === 'pid') && !asText(value[directive])?.startsWith('service:')) continue
      warnings.push(`${name}: ${directive} is not applied to the graph.`)
    }
    if (isMapping(value.build) && Object.hasOwn(value.build, 'additional_contexts')) {
      warnings.push(`${name}: build.additional_contexts is not applied to the graph.`)
    }

    for (const key of ['depends_on', 'networks']) {
      const field = value[key]
      if (field != null && !isMapping(field) && (!Array.isArray(field) || field.some((item) => typeof item !== 'string'))) {
        warnings.push(`${name}: ${key} must be a list of names or a mapping.`)
      }
    }
    const dependencies = referenceNames(value.depends_on).map((dependency) => {
      const options = isMapping(value.depends_on) ? value.depends_on[dependency] : undefined
      if (!serviceNames.has(dependency)) warnings.push(`${name}: dependency "${dependency}" is not defined.`)
      return { name: dependency, condition: isMapping(options) ? asText(options.condition) : undefined }
    })

    const networkMode = asText(value.network_mode)
    let serviceNetworks = referenceNames(value.networks)
    if (networkMode) {
      if (value.networks != null) warnings.push(`${name}: networks and network_mode are declared together. Network links are omitted.`)
      if (networkMode.startsWith('service:') && !serviceNames.has(networkMode.slice(8))) {
        warnings.push(`${name}: network_mode references undefined service "${networkMode.slice(8)}".`)
      }
      if (!['host', 'none', 'bridge'].includes(networkMode) && !networkMode.startsWith('service:')) {
        warnings.push(`${name}: network_mode "${networkMode}" cannot be resolved from this file.`)
      }
      serviceNetworks = []
    } else if (value.networks == null || (Array.isArray(value.networks) && !value.networks.length)
      || (isMapping(value.networks) && !Object.keys(value.networks).length)) {
      serviceNetworks = ['default']
    }
    for (const network of serviceNetworks) {
      if (network === 'default') networks.add(network)
      if (!networks.has(network)) warnings.push(`${name}: network "${network}" is not defined.`)
    }

    const mounts = readEntries(value.volumes, `${name}: volumes`, warnings, parseMount)
    for (const mount of mounts) {
      if (mount.type === 'unresolved') warnings.push(`${name}: mount source "${mount.source}" needs interpolation to determine its type.`)
      if (mount.type === 'volume' && mount.source && !volumes.has(mount.source)) {
        warnings.push(`${name}: volume "${mount.source}" is not defined.`)
      }
    }
    return {
      name,
      image: asText(value.image),
      build: isMapping(value.build) ? asText(value.build.context) ?? '.' : asText(value.build),
      ports: readEntries(value.ports, `${name}: ports`, warnings, portLabel),
      exposedPorts: readEntries(value.expose, `${name}: expose`, warnings, asText),
      dependencies,
      networks: [...new Set(serviceNetworks)],
      networkMode,
      mounts,
    }
  })

  return { services, networks: [...networks], volumes: [...volumes], warnings }
}
