import { lazy, Suspense, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { parseCompose, type ComposeModel, type Service } from './compose'
import example from '../examples/compose.yaml?raw'

const ComposeGraph = lazy(() => import('./ComposeGraph'))

function DetailList({ title, children, empty }: { title: string; children: ReactNode[]; empty: string }) {
  return (
    <section className="detail-section">
      <h3>{title}</h3>
      {children.length ? <ul>{children}</ul> : <p>{empty}</p>}
    </section>
  )
}

function Inspector({ service, model, close }: { service?: Service; model: ComposeModel; close: () => void }) {
  const users = model.services.filter((candidate) => candidate.dependencies.some(({ name }) => name === service?.name))
  const defined = new Set(model.services.map(({ name }) => name))
  const mountLabels: Record<string, string> = { volume: 'Named volume', bind: 'Bind mount', anonymous: 'Anonymous volume', unresolved: 'Unresolved source' }
  return (
    <aside className="inspector" aria-label="Service details">
      <div className="inspector-heading">
        <h2>Service details</h2>
        {service && <button className="close" type="button" aria-label="Clear selected service" onClick={close}>×</button>}
      </div>
      {service ? (
        <>
          <div className="service-summary">
            <h3><span className="service kind-icon" aria-hidden="true" />{service.name}</h3>
            {service.image && <p>Image <code>{service.image}</code></p>}
            {service.build && <p>Build context <code>{service.build}</code></p>}
          </div>
          <DetailList title="Ports" empty="No declared ports">
            {[
              ...service.ports.map((port, index) => <li key={`ports-${index}`}><code>{port}</code></li>),
              ...service.exposedPorts.map((port, index) => <li key={`expose-${index}`}><code>{port}</code><span className="detail-tag">Expose</span></li>),
            ]}
          </DetailList>
          <DetailList title="Depends on" empty="No declared dependencies">
            {service.dependencies.map(({ name, condition }, index) => (
              <li key={index}><code>{name}</code>{condition && <span className="detail-tag">{condition}</span>}{!defined.has(name) && <span className="detail-tag">Undefined</span>}</li>
            ))}
          </DetailList>
          <DetailList title="Required by" empty="No dependents">
            {users.map(({ name }) => <li key={name}><code>{name}</code></li>)}
          </DetailList>
          <DetailList title="Networks" empty="No declared networks">
            {service.networkMode
              ? [<li key="mode">Network mode <code>{service.networkMode}</code></li>]
              : service.networks.map((name) => <li key={name}><code>{name}</code>{!model.networks.includes(name) && <span className="detail-tag">Undefined</span>}</li>)}
          </DetailList>
          <DetailList title="Mounts" empty="No declared mounts">
            {service.mounts.map((mount, index) => (
              <li className="mount-item" key={index}>
                <span>{mountLabels[mount.type] ?? mount.type}{mount.options && <span className="detail-tag">{mount.options}</span>}</span>
                <code>{mount.source && `${mount.source} → `}{mount.target}</code>
              </li>
            ))}
          </DetailList>
        </>
      ) : <p className="inspector-empty">Select a service in the graph to view its configuration.</p>}
    </aside>
  )
}

export default function App() {
  const [loaded, setLoaded] = useState<{ name: string; model: ComposeModel; revision: number }>()
  const [selected, setSelected] = useState<string>()
  const [showNetworks, setShowNetworks] = useState(false)
  const [showVolumes, setShowVolumes] = useState(false)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const importId = useRef(0)
  const dragDepth = useRef(0)
  const model = loaded?.model

  function showFile(text: string, name: string, revision: number) {
    try {
      const parsed = parseCompose(text)
      setLoaded({ name, model: parsed, revision })
      setSelected(undefined)
      setError('')
    } catch (failure) {
      setError(`${name}: ${failure instanceof Error ? failure.message : 'Could not parse this file.'}`)
    }
  }

  async function importFile(file: File) {
    const revision = ++importId.current
    if (!/\.ya?ml$/i.test(file.name)) {
      setError('Choose a .yaml or .yml file.')
      return
    }
    try {
      const text = await file.text()
      if (revision === importId.current) showFile(text, file.name, revision)
    } catch {
      if (revision === importId.current) setError(`Could not read "${file.name}".`)
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (event.dataTransfer.files.length > 1) {
      importId.current += 1
      setError('Drop one Compose file at a time.')
      return
    }
    const file = event.dataTransfer.files[0]
    if (file) void importFile(file)
  }

  return (
    <main>
      <header className="hero">
        <div className="brand-icon" aria-hidden="true"><i /><i /><i /></div>
        <div>
          <h1>Compose Explorer</h1>
          <p>Explore the dependencies, networks, and volumes declared in a Docker Compose file.</p>
        </div>
      </header>
      <section
        className={`workspace ${dragging ? 'dragging' : ''}`}
        aria-label="Compose workspace"
        onDragEnter={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          dragDepth.current += 1
          setDragging(true)
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (dragDepth.current === 0) setDragging(false)
        }}
        onDrop={drop}
      >
        <div className="import-bar">
          <div className="file-info" aria-live="polite">
            <strong>{loaded?.name ?? 'Drop a Compose file here'}</strong>
            <span>{loaded ? `${model?.services.length} services · File processed locally` : '.yaml or .yml · Files stay in your browser'}</span>
          </div>
          <div className="import-actions">
            <input ref={input} type="file" accept=".yaml,.yml" hidden onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void importFile(file)
              event.target.value = ''
            }} />
            <button type="button" className="button secondary" onClick={() => input.current?.click()}>{loaded ? 'Replace file' : 'Choose file'}</button>
            <button type="button" className="button primary" onClick={() => showFile(example, 'example.compose.yaml', ++importId.current)}>Try an example</button>
          </div>
        </div>
        {error && <p className="notice error" role="alert">{error}</p>}
        {!!model?.warnings.length && (
          <details className="notice warnings" key={loaded?.revision}>
            <summary>{model.warnings.length} {model.warnings.length === 1 ? 'warning' : 'warnings'}</summary>
            <ul>{model.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
          </details>
        )}
        <div className={`work-area ${model ? 'with-graph' : ''}`}>
          <section className="graph-panel" aria-label="Dependency graph">
            <div className="graph-toolbar">
              <h2>Dependency graph</h2>
              <div className="graph-options">
                <label><input type="checkbox" checked={showNetworks} disabled={!model} onChange={(event) => setShowNetworks(event.target.checked)} /><span className="kind-dot network" />Networks</label>
                <label><input type="checkbox" checked={showVolumes} disabled={!model} onChange={(event) => setShowVolumes(event.target.checked)} /><span className="kind-dot volume" />Volumes</label>
              </div>
            </div>
            <div className="canvas">
              {loaded && model ? (
                <Suspense fallback={<p className="graph-loading" role="status">Loading graph…</p>}>
                  <ComposeGraph key={loaded.revision} model={model} showNetworks={showNetworks} showVolumes={showVolumes}
                    selected={selected} onSelect={setSelected} onClear={() => setSelected(undefined)} />
                </Suspense>
              ) : (
                <div className="empty">
                  <div className="empty-graphic" aria-hidden="true"><i /><i /><i /></div>
                  <h3>No Compose file loaded</h3>
                  <p>Import a file or try the example to see how its services fit together.</p>
                </div>
              )}
            </div>
            {model && <p className="legend"><span><i className="service kind-dot" />Service</span><span className="arrow-key">→</span> Depends on</p>}
          </section>
          {model && <Inspector service={model.services.find(({ name }) => name === selected)} model={model} close={() => setSelected(undefined)} />}
        </div>
      </section>
      <footer>Declared configuration only. No Docker connection required.</footer>
    </main>
  )
}
