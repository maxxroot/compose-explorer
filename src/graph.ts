import { graphlib, layout } from '@dagrejs/dagre'
import { MarkerType, type Edge, type Node } from '@xyflow/react'
import type { ComposeModel } from './compose'
import { messages, type Language } from './locales'

export const nodeWidth = 188
export const nodeHeight = 62

export type NodeKind = 'service' | 'network' | 'volume'
export type ExplorerNode = Node<{ name: string; kind: NodeKind; detail?: string; findingCount?: number; hasHighPriority?: boolean }, 'compose'>

const id = (kind: NodeKind, name: string) => `${kind}:${name}`

export function buildGraph(model: ComposeModel, showNetworks: boolean, showVolumes: boolean, language: Language = 'en') {
  const copy = messages[language]
  const serviceIds = new Set(model.services.map((service) => service.name))
  const networkIds = new Set(model.networks)
  const volumeIds = new Set(model.volumes)
  const layoutGraph = new graphlib.Graph()
    .setGraph({ rankdir: 'LR', ranksep: 92, nodesep: 42, marginx: 0, marginy: 0 })
    .setDefaultEdgeLabel(() => ({}))
  const edges: Edge[] = []

  for (const service of model.services) {
    layoutGraph.setNode(id('service', service.name), { width: nodeWidth, height: nodeHeight })
  }

  for (const service of model.services) {
    for (const name of new Set(service.dependencies.map((dependency) => dependency.name))) {
      if (!serviceIds.has(name)) continue
      const source = id('service', service.name)
      const target = id('service', name)
      layoutGraph.setEdge(source, target)
      edges.push({
        id: JSON.stringify([source, target]),
        source,
        target,
        sourceHandle: 'depends',
        targetHandle: 'dependent',
        markerEnd: { type: MarkerType.ArrowClosed, width: 19, height: 19, color: '#52736b' },
        ariaLabel: copy.dependencyEdge(service.name, name),
      })
    }
  }

  layout(layoutGraph)
  const nodes: ExplorerNode[] = model.services.map((service) => {
    const nodeId = id('service', service.name)
    const position = layoutGraph.node(nodeId)
    return {
      id: nodeId,
      type: 'compose',
      data: {
        name: service.name,
        kind: 'service',
        detail: service.image ?? service.build,
        findingCount: service.findings.length,
        hasHighPriority: service.findings.some(({ severity }) => severity === 'high'),
      },
      position: { x: position.x - nodeWidth / 2, y: position.y - nodeHeight / 2 },
    }
  })

  const maxX = nodes.reduce((max, node) => Math.max(max, node.position.x + nodeWidth), 0)
  const maxY = nodes.reduce((max, node) => Math.max(max, node.position.y + nodeHeight), 0)

  function addResources(kind: 'network' | 'volume', names: string[], y: number) {
    if (!names.length) return
    const width = names.length * (nodeWidth + 32) - 32
    const startX = (maxX - width) / 2
    for (const [index, name] of names.entries()) {
      nodes.push({
        id: id(kind, name),
        type: 'compose',
        data: { name, kind },
        position: { x: startX + index * (nodeWidth + 32), y },
      })
    }
  }

  if (showNetworks) addResources('network', model.networks, maxY + 105)
  if (showVolumes) addResources('volume', model.volumes, maxY + (showNetworks && model.networks.length ? 220 : 105))

  function linkResource(service: string, kind: 'network' | 'volume', name: string) {
    const source = id('service', service)
    const target = id(kind, name)
    edges.push({
      id: JSON.stringify([source, target]),
      source,
      target,
      sourceHandle: 'resources',
      targetHandle: 'users',
      className: `edge-${kind}`,
      ariaLabel: copy.resourceEdge(service, kind, name),
    })
  }

  for (const service of model.services) {
    if (showNetworks) {
      for (const name of service.networks) {
        if (networkIds.has(name)) linkResource(service.name, 'network', name)
      }
    }
    if (showVolumes) {
      const names = new Set(service.mounts.flatMap((mount) => mount.type === 'volume' && mount.source ? [mount.source] : []))
      for (const name of names) {
        if (volumeIds.has(name)) linkResource(service.name, 'volume', name)
      }
    }
  }

  return { nodes, edges }
}
