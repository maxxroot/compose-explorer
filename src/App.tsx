import { lazy, Suspense, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { ComposeError, parseCompose, type ComposeModel, type Service } from './compose'
import { findingCopy, languages, localized, messages, preferredLanguage, type Language, type LocalizedText } from './locales'
import type { Ref } from 'react'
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

function Inspector({ service, model, close, language, heading }: { service?: Service; model: ComposeModel; close: () => void; language: Language; heading: Ref<HTMLHeadingElement> }) {
  const users = model.services.filter((candidate) => candidate.dependencies.some(({ name }) => name === service?.name))
  const defined = new Set(model.services.map(({ name }) => name))
  const copy = messages[language]
  return (
    <aside className="inspector" aria-label={copy.details}>
      <div className="inspector-heading">
        <h2 ref={heading} tabIndex={-1}>{copy.details}</h2>
        {service && <button className="close" type="button" aria-label={copy.clear} onClick={close}>×</button>}
      </div>
      {service ? (
        <>
          <div className="service-summary">
            <h3><span className="service kind-icon" aria-hidden="true" />{service.name}</h3>
            {service.image && <p>{copy.image} <code>{service.image}</code></p>}
            {service.build && <p>{copy.build} <code>{service.build}</code></p>}
          </div>
          {service.findings.length > 0 && (
            <section className="detail-section service-findings" aria-label={copy.security}>
              <h3>{copy.security}</h3>
              <ul>
                {service.findings.map(({ rule, evidence, severity }) => {
                  const [title, advice] = findingCopy[language][rule]
                  return (
                    <li key={JSON.stringify([rule, evidence])}>
                      <div><strong>{title}</strong> <span className={`finding-badge ${severity}`}>{copy[severity]}</span></div>
                      <code>{evidence}</code>
                      <p>{advice}</p>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
          <DetailList title={copy.ports} empty={copy.noPorts}>
            {[
              ...service.ports.map((port, index) => <li key={`ports-${index}`}><code>{port}</code></li>),
              ...service.exposedPorts.map((port, index) => <li key={`expose-${index}`}><code>{port}</code><span className="detail-tag">{copy.expose}</span></li>),
            ]}
          </DetailList>
          <DetailList title={copy.depends} empty={copy.noDependencies}>
            {service.dependencies.map(({ name, condition }, index) => (
              <li key={index}><code>{name}</code>{condition && <span className="detail-tag">{condition}</span>}{!defined.has(name) && <span className="detail-tag">{copy.undefined}</span>}</li>
            ))}
          </DetailList>
          <DetailList title={copy.dependents} empty={copy.noDependents}>
            {users.map(({ name }) => <li key={name}><code>{name}</code></li>)}
          </DetailList>
          <DetailList title={copy.networks} empty={copy.noNetworks}>
            {service.networkMode
              ? [<li key="mode">{copy.networkMode} <code>{service.networkMode}</code></li>]
              : service.networks.map((name) => <li key={name}><code>{name}</code>{!model.networks.includes(name) && <span className="detail-tag">{copy.undefined}</span>}</li>)}
          </DetailList>
          <DetailList title={copy.mounts} empty={copy.noMounts}>
            {service.mounts.map((mount, index) => (
              <li className="mount-item" key={index}>
                <span>{copy.mountKind[mount.type as keyof typeof copy.mountKind] ?? mount.type}{mount.options && <span className="detail-tag">{mount.options}</span>}</span>
                <code>{mount.source && `${mount.source} → `}{mount.target}</code>
              </li>
            ))}
          </DetailList>
        </>
      ) : <p className="inspector-empty">{copy.select}</p>}
    </aside>
  )
}

const languageStorageKey = 'compose-explorer.language'

function initialLanguage(): Language {
  const preferences = navigator.languages.length ? navigator.languages : [navigator.language]
  try {
    return preferredLanguage(preferences, localStorage.getItem(languageStorageKey))
  } catch {
    return preferredLanguage(preferences)
  }
}

function LanguagePicker({ language, onChange }: { language: Language; onChange: (language: Language) => void }) {
  const panel = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  const copy = messages[language]
  function close() {
    if (panel.current) panel.current.open = false
    trigger.current?.focus()
  }
  return (
    <details
      className="language-picker"
      ref={panel}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.preventDefault()
          close()
        }
      }}
    >
      <summary ref={trigger} aria-label={`${copy.language}: ${languages[language]}`} title={copy.language}>
        <span className="globe" aria-hidden="true" />
      </summary>
      <ul aria-label={copy.language}>
        {(Object.keys(languages) as Language[]).map((option) => (
          <li key={option}>
            <button type="button" lang={option} aria-pressed={option === language} onClick={() => {
              onChange(option)
              close()
            }}>
              {languages[option]}
              {option === language && <span aria-hidden="true">✓</span>}
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}

function SecurityOverview({ model, language, select }: { model: ComposeModel; language: Language; select: (name: string) => void }) {
  const copy = messages[language]
  const flagged = model.services.flatMap(({ name, findings }) => findings.length ? [{
    name,
    count: findings.length,
    high: findings.filter(({ severity }) => severity === 'high').length,
  }] : []).sort((first, second) => second.high - first.high || second.count - first.count)
  const count = flagged.reduce((total, service) => total + service.count, 0)
  const high = flagged.reduce((total, service) => total + service.high, 0)
  return (
    <details className="notice security-overview">
      <summary>
        <span>{copy.security}</span>
        <span className={`finding-badge ${count ? 'review' : 'neutral'}`}>{count ? copy.findings(count) : copy.noFindings}</span>
        {high > 0 && <span className="finding-badge high">{copy.highCount(high)}</span>}
      </summary>
      <p>{copy.securityScope}</p>
      {flagged.length > 0 && (
        <ul>
          {flagged.map((service) => (
            <li key={service.name}>
              <button type="button" onClick={() => select(service.name)}>
                <strong>{service.name}</strong>
                <span className={`finding-badge ${service.high ? 'high' : 'review'}`}>{copy.findings(service.count)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}

export default function App() {
  const [language, setLanguage] = useState(initialLanguage)
  const copy = messages[language]
  const [loaded, setLoaded] = useState<{ name: string; model: ComposeModel; revision: number }>()
  const [selected, setSelected] = useState<string>()
  const [showNetworks, setShowNetworks] = useState(false)
  const [showVolumes, setShowVolumes] = useState(false)
  const [error, setError] = useState<LocalizedText>()
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const inspectorHeading = useRef<HTMLHeadingElement>(null)
  const importId = useRef(0)
  const dragDepth = useRef(0)
  const model = loaded?.model

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  function changeLanguage(next: Language) {
    setLanguage(next)
    try {
      localStorage.setItem(languageStorageKey, next)
    } catch {
      // The in-memory choice still applies when storage is disabled.
    }
  }

  function showFile(text: string, name: string, revision: number) {
    try {
      const parsed = parseCompose(text)
      setLoaded({ name, model: parsed, revision })
      setSelected(undefined)
      setError(undefined)
    } catch (failure) {
      const detail = failure instanceof ComposeError ? failure.translation : localized((text) => text.parseFile)
      setError({ en: `${name}: ${detail.en}`, fr: `${name} : ${detail.fr}` })
    }
  }

  async function importFile(file: File) {
    const revision = ++importId.current
    if (!/\.ya?ml$/i.test(file.name)) {
      setError(localized((text) => text.chooseYaml))
      return
    }
    try {
      const text = await file.text()
      if (revision === importId.current) showFile(text, file.name, revision)
    } catch {
      if (revision === importId.current) setError(localized((text) => text.readFile(file.name)))
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (event.dataTransfer.files.length > 1) {
      importId.current += 1
      setError(localized((text) => text.oneFile))
      return
    }
    const file = event.dataTransfer.files[0]
    if (file) void importFile(file)
  }

  return (
    <main>
      <header className="hero">
        <div className="brand-icon" aria-hidden="true"><i /><i /><i /></div>
        <div className="hero-copy">
          <h1>Compose Explorer</h1>
          <p>{copy.tagline}</p>
        </div>
        <LanguagePicker language={language} onChange={changeLanguage} />
      </header>
      <section
        className={`workspace ${dragging ? 'dragging' : ''}`}
        aria-label={copy.workspace}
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
            <strong>{loaded?.name ?? copy.dropHere}</strong>
            <span>{model ? copy.loaded(model.services.length) : copy.filesLocal}</span>
          </div>
          <div className="import-actions">
            <input ref={input} type="file" accept=".yaml,.yml" hidden onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void importFile(file)
              event.target.value = ''
            }} />
            <button type="button" className="button secondary" onClick={() => input.current?.click()}>{loaded ? copy.replace : copy.choose}</button>
            <button type="button" className="button primary" onClick={() => showFile(example, 'example.compose.yaml', ++importId.current)}>{copy.example}</button>
          </div>
        </div>
        {error && <p className="notice error" role="alert">{error[language]}</p>}
        {!!model?.warnings.length && (
          <details className="notice warnings" key={`warnings-${loaded?.revision}`}>
            <summary>{copy.warnings(model.warnings.length)}</summary>
            <ul>{model.warnings.map((warning, index) => <li key={index}>{warning[language]}</li>)}</ul>
          </details>
        )}
        {loaded && model && (
          <SecurityOverview key={`security-${loaded.revision}`} model={model} language={language} select={(name) => {
            setSelected(name)
            inspectorHeading.current?.focus()
          }} />
        )}
        <div className={`work-area ${model ? 'with-graph' : ''}`}>
          <section className="graph-panel" aria-label={copy.graph}>
            <div className="graph-toolbar">
              <h2>{copy.graph}</h2>
              <div className="graph-options">
                <label><input type="checkbox" checked={showNetworks} disabled={!model} onChange={(event) => setShowNetworks(event.target.checked)} /><span className="kind-dot network" />{copy.networks}</label>
                <label><input type="checkbox" checked={showVolumes} disabled={!model} onChange={(event) => setShowVolumes(event.target.checked)} /><span className="kind-dot volume" />{copy.volumes}</label>
              </div>
            </div>
            <div className="canvas">
              {loaded && model ? (
                <Suspense fallback={<p className="graph-loading" role="status">{copy.loading}</p>}>
                  <ComposeGraph key={loaded.revision} model={model} language={language} showNetworks={showNetworks} showVolumes={showVolumes}
                    selected={selected} onSelect={setSelected} onClear={() => setSelected(undefined)} />
                </Suspense>
              ) : (
                <div className="empty">
                  <div className="empty-graphic" aria-hidden="true"><i /><i /><i /></div>
                  <h3>{copy.noFile}</h3>
                  <p>{copy.empty}</p>
                </div>
              )}
            </div>
            {model && <p className="legend"><span><i className="service kind-dot" />{copy.kind.service}</span><span className="arrow-key">→</span> {copy.depends}</p>}
          </section>
          {model && <Inspector service={model.services.find(({ name }) => name === selected)} model={model} language={language} heading={inspectorHeading} close={() => setSelected(undefined)} />}
        </div>
      </section>
      <footer>{copy.footer}</footer>
    </main>
  )
}
