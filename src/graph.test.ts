import { describe, expect, it } from 'vitest'
import { parseCompose } from './compose'
import { buildGraph, nodeHeight, nodeWidth } from './graph'

const model = parseCompose(`
services:
  app:
    depends_on: [db, missing]
    networks: [cache, missing]
    volumes: [cache:/data, cache:/backup, ./config:/config, missing:/lost]
  db: {}
networks:
  cache: {}
volumes:
  cache: {}
`)

describe('buildGraph', () => {
  it('orients arrows from requester to dependency and skips unresolved edges', () => {
    const { nodes, edges } = buildGraph(model, false, false)
    expect(nodes.map(({ id }) => id)).toEqual(['service:app', 'service:db'])
    expect(edges).toEqual([expect.objectContaining({ source: 'service:app', target: 'service:db', markerEnd: expect.anything() })])
    expect(nodes[1].position.x - nodes[0].position.x).toBeGreaterThan(nodeWidth)
  })

  it('toggles resources independently and links only defined named resources', () => {
    const targets = (networks: boolean, volumes: boolean) => buildGraph(model, networks, volumes).edges.map(({ target }) => target)
    expect(targets(true, false)).toEqual(['service:db', 'network:cache', 'network:default'])
    expect(targets(false, true)).toEqual(['service:db', 'volume:cache'])
    expect(targets(true, true)).toEqual(['service:db', 'network:cache', 'volume:cache', 'network:default'])
    expect(buildGraph(model, true, true).nodes.map(({ id }) => id)).toEqual([
      'service:app', 'service:db', 'network:cache', 'network:default', 'volume:cache',
    ])
  })

  it('lays out cyclic and disconnected services without overlapping boxes', () => {
    const cycle = parseCompose('services: { a: { depends_on: [b, a] }, b: { depends_on: [a] }, c: {} }')
    const { nodes, edges } = buildGraph(cycle, false, false)
    expect(edges).toHaveLength(3)
    for (const [index, { position }] of nodes.entries()) {
      expect(Number.isFinite(position.x) && Number.isFinite(position.y)).toBe(true)
      for (const other of nodes.slice(index + 1)) {
        const overlap = Math.abs(position.x - other.position.x) < nodeWidth && Math.abs(position.y - other.position.y) < nodeHeight
        expect(overlap).toBe(false)
      }
    }
  })
})
