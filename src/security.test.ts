import { describe, expect, it } from 'vitest'
import { parseCompose } from './compose'

function findings(configuration: string) {
  return parseCompose(configuration).services[0].findings
}

describe('security checks on Compose declarations', () => {
  it('identifies host access, privilege, and weakened confinement without reading environment values', () => {
    const result = findings(`
services:
  app:
    privileged: true
    pid: host
    ipc: host
    network_mode: host
    user: '0:1000'
    cap_add: [CAP_SYS_ADMIN, NET_BIND_SERVICE, CAP_SYS_ADMIN]
    security_opt: ['seccomp=unconfined', 'label:disable', 'no-new-privileges:true']
    devices: ['/dev/fuse:/dev/fuse']
    environment: { TOKEN: private-test-value }
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - /etc:/host/etc:ro
      - type: bind
        source: /var/lib/docker
        target: /data
      - /var/cache/..:/cache
      - /:/host
`)
    expect(result.map(({ rule }) => rule)).toEqual([
      'privileged', 'hostPid', 'powerfulCapability', 'unconfined', 'unconfined', 'dockerSocket',
      'hostBindWrite', 'hostBindWrite', 'hostBindWrite', 'hostNetwork', 'hostIpc', 'rootUser', 'addedCapability', 'hostDevices', 'hostBindRead',
    ])
    expect(result.find(({ rule }) => rule === 'dockerSocket')).toMatchObject({ severity: 'high', evidence: expect.stringContaining('(ro)') })
    expect(JSON.stringify(result)).not.toContain('private-test-value')
  })

  it('distinguishes wildcard, default, specific and unresolved addresses in short and long port syntax', () => {
    const result = findings(`
services:
  app:
    expose: [5432]
    ports:
      - 80
      - '8080:80'
      - '0.0.0.0:8081:81'
      - '[::]:8082:82'
      - '[::1]:8083:83'
      - '127.0.0.1:8084:84'
      - '192.168.10.5:8085:85'
      - '${'${HOST:-127.0.0.1}'}:8086:86'
      - '${'${FULL_MAPPING}'}'
      - target: 87
        published: 8087
        host_ip: '::'
      - target: 88
        published: 8088
        host_ip: '::1'
      - target: 89
        published: 8089
`)
    expect(result.map(({ evidence }) => evidence)).toEqual([
      '80', '8080:80', '0.0.0.0:8081:81', '[::]:8082:82', '[::] · 8087 → 87', '8089 → 89',
    ])
    expect(result.every(({ rule }) => rule === 'wildcardPort')).toBe(true)
  })

  it('avoids inferring privileges, file access or wildcard bindings from unresolved or unrelated settings', () => {
    const result = findings(`
services:
  app:
    privileged: false
    user: 1000
    security_opt: ['no-new-privileges:true']
    cap_drop: [ALL]
    expose: [5432]
    ports: ['[::1]:5432:5432']
    volumes:
      - cache:/var/run/docker.sock
      - ./settings:/etc/settings
      - /etc-backup:/backup
      - type: bind
        source: '${'${BIND_ROOT}'}'
        target: /tmp
volumes: { cache: {} }
`)
    expect(result).toEqual([])
  })

  it('treats a published port on host networking separately', () => {
    expect(findings('services: { app: { network_mode: host, ports: ["80:80"] } }').map(({ rule }) => rule)).toEqual(['hostNetwork'])
  })
})
