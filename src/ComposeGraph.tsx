import { createContext, useContext, useMemo } from 'react'
import { Background, BackgroundVariant, Controls, Handle, Position, ReactFlow, type NodeProps } from '@xyflow/react'
import type { ComposeModel } from './compose'
import { buildGraph, type ExplorerNode } from './graph'
import { messages, type Language } from './locales'

const Selection = createContext<{ selected?: string; language: Language; select: (name: string) => void }>({ language: 'en', select: () => {} })

function ComposeNode({ data }: NodeProps<ExplorerNode>) {
  const { selected, language, select } = useContext(Selection)
  const copy = messages[language]
  if (data.kind !== 'service') {
    return (
      <div className={`graph-node ${data.kind}`}>
        <Handle type="target" position={Position.Top} id="users" />
        <span className="kind-icon" aria-hidden="true" />
        <span className="node-copy"><strong title={data.name}>{data.name}</strong><small>{copy.kind[data.kind]}</small></span>
      </div>
    )
  }
  return (
    <div className={`graph-node service ${selected === data.name ? 'active' : ''}`}>
      <Handle type="target" position={Position.Left} id="dependent" />
      <button className="node-button nodrag nopan" type="button" aria-pressed={selected === data.name} onClick={() => select(data.name)}>
        <span className="kind-icon" aria-hidden="true" />
        <span className="node-copy"><strong title={data.name}>{data.name}</strong><small title={data.detail}>{data.detail ?? copy.kind.service}</small></span>
        {!!data.findingCount && (
          <span className={`node-finding finding-badge ${data.hasHighPriority ? 'high' : 'review'}`}
            role="img" title={copy.findings(data.findingCount)} aria-label={copy.findings(data.findingCount)}>
            ! {data.findingCount}
          </span>
        )}
      </button>
      <Handle type="source" position={Position.Right} id="depends" />
      <Handle type="source" position={Position.Bottom} id="resources" />
    </div>
  )
}

const nodeTypes = { compose: ComposeNode }

interface GraphProps {
  model: ComposeModel
  language: Language
  showNetworks: boolean
  showVolumes: boolean
  selected?: string
  onSelect: (name: string) => void
  onClear: () => void
}

export default function ComposeGraph({ model, language, showNetworks, showVolumes, selected, onSelect, onClear }: GraphProps) {
  const graph = useMemo(() => buildGraph(model, showNetworks, showVolumes, language), [model, showNetworks, showVolumes, language])
  const copy = messages[language]
  return (
    <Selection.Provider value={{ selected, language, select: onSelect }}>
      <ReactFlow
        key={`${showNetworks}-${showVolumes}`}
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.18, maxZoom: 1.15 }}
        minZoom={0.05}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        defaultEdgeOptions={{ style: { stroke: '#52736b', strokeWidth: 1.8 } }}
        ariaLabelConfig={{
          'controls.ariaLabel': copy.controls,
          'controls.zoomIn.ariaLabel': copy.zoomIn,
          'controls.zoomOut.ariaLabel': copy.zoomOut,
          'controls.fitView.ariaLabel': copy.fitView,
        }}
        onPaneClick={onClear}
      >
        <Background variant={BackgroundVariant.Dots} gap={21} size={1.3} color="#c6d3ce" />
        <Controls showInteractive={false} fitViewOptions={{ padding: 0.18, maxZoom: 1.15 }} />
      </ReactFlow>
    </Selection.Provider>
  )
}
