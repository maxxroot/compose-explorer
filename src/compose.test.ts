import { describe, expect, it } from 'vitest'
import { parseCompose } from './compose'

describe('parseCompose', () => {
  it('reads short and long service declarations without substituting variables', () => {
    const model = parseCompose(`
services:
  web:
    image: example/web:${'${TAG}'}
    build: ./web
    depends_on: [worker]
    networks: [frontend]
    ports:
      - "127.0.0.1:${'${PORT:-8080}'}:80"
      - 443
    expose: [9100]
    volumes:
      - cache:/cache:ro
      - ./settings:/etc/web
      - '${'${SOURCE:-./settings}'}:/opt/settings'
      - 'C:\\work\\config:/windows'
      - /scratch
  worker:
    build:
      context: ${'${WORKER_CONTEXT}'}
    ports:
      - target: 9000
        published: "9001"
        protocol: udp
        host_ip: "::1"
    depends_on:
      db:
        condition: service_healthy
    networks:
      frontend:
        aliases: [jobs]
    volumes:
      - type: bind
        source: ${'${HOST_DIR}'}
        target: /work
        read_only: true
      - type: volume
        source: cache
        target: /var/cache
      - type: tmpfs
        target: /tmp
  db:
    image: postgres
networks:
  frontend:
volumes:
  cache:
`)
    const [web, worker, db] = model.services
    expect(web).toMatchObject({
      image: 'example/web:${TAG}',
      build: './web',
      dependencies: [{ name: 'worker' }],
      networks: ['frontend'],
      ports: ['127.0.0.1:${PORT:-8080}:80', '443'],
      exposedPorts: ['9100'],
      mounts: [
        { type: 'volume', source: 'cache', target: '/cache', options: 'ro' },
        { type: 'bind', source: './settings', target: '/etc/web' },
        { type: 'unresolved', source: '${SOURCE:-./settings}', target: '/opt/settings' },
        { type: 'bind', source: 'C:\\work\\config', target: '/windows' },
        { type: 'anonymous', target: '/scratch' },
      ],
    })
    expect(worker).toMatchObject({
      build: '${WORKER_CONTEXT}',
      ports: ['[::1] · 9001 → 9000/udp'],
      dependencies: [{ name: 'db', condition: 'service_healthy' }],
      networks: ['frontend'],
      mounts: [
        { type: 'bind', source: '${HOST_DIR}', target: '/work', options: 'ro' },
        { type: 'volume', source: 'cache', target: '/var/cache' },
        { type: 'tmpfs', target: '/tmp' },
      ],
    })
    expect(db.networks).toEqual(['default'])
    expect(model.warnings.map(({ en }) => en)).toEqual([expect.stringContaining('needs interpolation')])
  })

  it('includes default when implicit or expressly referenced and handles network_mode separately', () => {
    const model = parseCompose(`
services:
  defaulted: {}
  explicit: { networks: [default] }
  empty: { networks: {} }
  host: { network_mode: host }
  shared: { network_mode: 'service:defaulted' }
  disabled: { network_mode: none }
`)
    expect(model.networks).toEqual(['default'])
    expect(model.services.map((service) => service.networks)).toEqual([
      ['default'], ['default'], ['default'], [], [], [],
    ])
    expect(model.services[4].networkMode).toBe('service:defaulted')
    expect(model.warnings).toEqual([])
    expect(parseCompose('services: { app: { network_mode: host } }').networks).toEqual([])
    expect(parseCompose('services: { app: {} }\nnetworks: { default: {} }').networks).toEqual(['default'])
  })

  it('keeps unresolved references in the model and reports unsupported directives', () => {
    const model = parseCompose(`
include: [base.yaml]
services:
  app:
    extends: { file: base.yaml, service: app }
    depends_on: [missing]
    networks: [wan]
    volumes: [store:/data, ./local:/config]
  sidecar:
    network_mode: 'service:unknown'
  other:
    network_mode: 'container:external'
`)
    expect(model.services[0]).toMatchObject({
      dependencies: [{ name: 'missing' }],
      networks: ['wan'],
      mounts: [{ type: 'volume', source: 'store' }, { type: 'bind', source: './local' }],
    })
    expect(model.warnings.map(({ en }) => en)).toEqual([
      expect.stringContaining('include'), expect.stringContaining('extends'),
      expect.stringContaining('dependency "missing"'), expect.stringContaining('network "wan"'),
      expect.stringContaining('volume "store"'), expect.stringContaining('undefined service "unknown"'),
      expect.stringContaining('cannot be resolved'),
    ])
  })

  it('supports YAML merges and excludes environment data from the model', () => {
    const model = parseCompose(`
x-base: &base
  image: alpine
  environment: { KEY: secret }
services:
  app:
    <<: *base
`)
    expect(model.services[0].image).toBe('alpine')
    expect(JSON.stringify(model)).not.toContain('secret')
  })

  it.each([
    ['services:\n  app: [bad', /Invalid YAML.*line/i],
    ['services: {}\n---\nservices: {}', /Invalid YAML/],
    ['volumes: {}', /must contain a services section/],
    ['services: {}', /services section is empty/],
    ['services: [app]', /services section must be a mapping/],
    ['services: { app: null }', /Service "app" must be a mapping/],
  ])('rejects invalid input %s', (source, message) => {
    expect(() => parseCompose(source)).toThrow(message)
  })
})
