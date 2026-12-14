import React, { useEffect, useRef, useState } from 'react'
import {
  BENCHMARK_LANGUAGE_SPACES,
  BENCHMARK_PROBLEM_SPACES,
  BENCHMARK_TRACKS,
  COMPUTATIONAL_BOTTLENECKS,
  HOST_LANGUAGES,
  MCP_CONFIG_SNIPPET,
  MCP_TOOLS_SUMMARY,
  METHOD_EXAMPLES,
  SIX_METHODS,
  STACK_FAILURE_MODES,
  UNIFICATION_ROWS,
  WORKLOAD_DOMAINS,
} from './examplesData.js'

function PeriwinkleDivider({ spaced = false }) {
  return (
    <div
      className={spaced ? 'nmk-flourish nmk-flourish-spaced' : 'nmk-flourish'}
      role="separator"
    >
      <span className="nmk-flourish-line" aria-hidden="true" />
      <span className="nmk-flourish-nodes" aria-hidden="true">
        <span className="nmk-dot" />
        <span className="nmk-diamond" />
        <span className="nmk-dot" />
      </span>
      <span className="nmk-flourish-line" aria-hidden="true" />
    </div>
  )
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button type="button" className="nmk-copy-btn" onClick={handleCopy}>
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

function handleRovingTabKey(event, items, currentId, onSelect, refsMap) {
  const idx = items.findIndex((it) => it.id === currentId)
  if (idx < 0) return
  let nextIdx = -1
  if (event.key === 'ArrowRight') nextIdx = (idx + 1) % items.length
  else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + items.length) % items.length
  else if (event.key === 'Home') nextIdx = 0
  else if (event.key === 'End') nextIdx = items.length - 1
  if (nextIdx < 0) return

  event.preventDefault()
  const nextItem = items[nextIdx]
  onSelect(nextItem.id)
  const btn = refsMap.current[nextItem.id]
  if (btn) {
    btn.focus()
    btn.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
}

function resolvePageFromLocation(fallback = 'overview') {
  if (typeof window === 'undefined') return fallback
  const path = window.location.pathname || ''
  const hash = window.location.hash || ''
  if (path.includes('failure-modes') || hash === '#stack-failures' || hash === '#failure-modes') {
    return 'failures'
  }
  if (path.includes('bottlenecks') || hash === '#bottlenecks') {
    return 'bottlenecks'
  }
  return fallback
}

function buildPageHref(pageId) {
  const inBackendDocs =
    typeof window !== 'undefined' && (window.location.pathname || '').startsWith('/backend')
  if (inBackendDocs) {
    if (pageId === 'failures') return '/backend/failure-modes'
    if (pageId === 'bottlenecks') return '/backend/bottlenecks'
    return '/backend/'
  }
  if (pageId === 'failures') return '#stack-failures'
  if (pageId === 'bottlenecks') return '#bottlenecks'
  return '#overview'
}

export default function App({ initialPage = 'overview' }) {
  const [activePage, setActivePage] = useState(() => resolvePageFromLocation(initialPage))
  const [activeLang, setActiveLang] = useState('python')
  const [activeMethod, setActiveMethod] = useState('solve')
  const [benchPivot, setBenchPivot] = useState('problem')
  const [activeProblemSpace, setActiveProblemSpace] = useState('all')
  const [activeBenchLang, setActiveBenchLang] = useState('fortran2018')

  useEffect(() => {
    setActivePage(resolvePageFromLocation(initialPage))
  }, [initialPage])

  useEffect(() => {
    const syncFromUrl = () => {
      setActivePage(resolvePageFromLocation(initialPage))
    }
    window.addEventListener('popstate', syncFromUrl)
    window.addEventListener('hashchange', syncFromUrl)
    return () => {
      window.removeEventListener('popstate', syncFromUrl)
      window.removeEventListener('hashchange', syncFromUrl)
    }
  }, [initialPage])

  const navigateToPage = (event, pageId) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return
    }
    event.preventDefault()
    const href = buildPageHref(pageId)
    setActivePage(pageId)
    if (typeof window !== 'undefined' && window.history?.pushState) {
      window.history.pushState(null, '', href)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const langTabRefs = useRef({})
  const methodTabRefs = useRef({})
  const benchTabRefs = useRef({})
  const examplesRef = useRef(null)

  const langObj =
    HOST_LANGUAGES.find((l) => l.id === activeLang) || HOST_LANGUAGES[0]
  const methodEx = METHOD_EXAMPLES[activeMethod] || METHOD_EXAMPLES.solve
  const callSnippet = methodEx.calls[langObj.id] || methodEx.calls.python

  const benchAxes =
    benchPivot === 'problem' ? BENCHMARK_PROBLEM_SPACES : BENCHMARK_LANGUAGE_SPACES
  const activeBenchId =
    benchPivot === 'problem' ? activeProblemSpace : activeBenchLang
  const setActiveBenchId =
    benchPivot === 'problem' ? setActiveProblemSpace : setActiveBenchLang
  const activeBenchAxis =
    benchAxes.find((b) => b.id === activeBenchId) || benchAxes[0]

  const visibleBenchmarks = BENCHMARK_TRACKS.filter((row) => {
    if (benchPivot === 'problem') {
      return activeProblemSpace === 'all' || row.problemSpace === activeProblemSpace
    }
    return row.languages.includes(activeBenchLang)
  })

  const handleCardJump = (methodId) => {
    setActiveMethod(methodId)
    if (examplesRef.current) {
      examplesRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  return (
    <div className="nmk-brochure">
      <div className="nmk-shell">
        <header className="nmk-topbar">
          <div className="nmk-brand">
            <span className="nmk-wordmark">NUMERAK</span>
            <span className="nmk-brand-tick" aria-hidden="true" />
            <span className="nmk-brand-sub">
              Pure Native GPU · Arbitrarily Precise Computational Backend
            </span>
          </div>

          <div className="nmk-topbar-right">
            <nav className="nmk-page-nav" aria-label="Primary pages">
              <a
                href={buildPageHref('overview')}
                className="nmk-page-btn"
                aria-current={activePage === 'overview' ? 'page' : undefined}
                onClick={(e) => navigateToPage(e, 'overview')}
              >
                Overview
              </a>
              <a
                href="/backend/smt"
                className="nmk-page-btn"
              >
                SMT &amp; Hardware DSL
              </a>
              <a
                href={buildPageHref('failures')}
                className="nmk-page-btn"
                aria-current={activePage === 'failures' ? 'page' : undefined}
                onClick={(e) => navigateToPage(e, 'failures')}
              >
                Stack Failure Modes
              </a>
              <a
                href={buildPageHref('bottlenecks')}
                className="nmk-page-btn"
                aria-current={activePage === 'bottlenecks' ? 'page' : undefined}
                onClick={(e) => navigateToPage(e, 'bottlenecks')}
              >
                5% Bottlenecks
              </a>
            </nav>

            {activePage === 'overview' && (
              <nav className="nmk-nav" aria-label="Section navigation">
                <a href="#workloads">Workloads</a>
                <a href="#benchmarks">Benchmarks</a>
                <a href="#methods">SDK Methods</a>
                <a href="#examples">Examples</a>
                <a href="#mcp">MCP Agents</a>
              </nav>
            )}
          </div>
        </header>

        <PeriwinkleDivider />

        <main>
          {activePage === 'failures' ? (
            <section id="failure-modes" aria-labelledby="failure-modes-heading">
              <div className="nmk-section-head">
                <h1 className="nmk-section-title" id="failure-modes-heading">
                  Failure Modes Across Disconnected Stacks vs. Unified GPU Resolution
                </h1>
                <p className="nmk-section-sub">
                  22 structural failure modes across compiled numerics, EDA routers, provers,
                  optimizers, control loops, and agent pipelines resolved inside one numerical system.
                </p>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-labelledby="nmk-failures-caption"
                className="nmk-table-region"
              >
                <table className="nmk-table nmk-tall-table">
                  <caption id="nmk-failures-caption">
                    Structural Stack Failure Modes, Unified Numerical Mechanism, and Measured Outcomes
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Stack &amp; Layer</th>
                      <th scope="col">Failure Mode in Production</th>
                      <th scope="col">How the Unified System Resolves It</th>
                      <th scope="col">What We Achieve</th>
                    </tr>
                  </thead>
                  <tbody>
                    {STACK_FAILURE_MODES.map((row) => (
                      <tr key={row.stack}>
                        <th scope="row">
                          {row.stack}
                          <span className="nmk-row-role">{row.layer}</span>
                        </th>
                        <td data-label="Failure Mode" className="nmk-failure-cell">
                          {row.failureMode}
                        </td>
                        <td data-label="How Unified Resolves It" className="nmk-unified-cell">
                          {row.howUnified}
                        </td>
                        <td data-label="What We Achieve" className="nmk-achieved-cell">
                          {row.achieved}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : activePage === 'bottlenecks' ? (
            <section id="bottlenecks" aria-labelledby="bottlenecks-heading">
              <div className="nmk-section-head">
                <h1 className="nmk-section-title" id="bottlenecks-heading">
                  The 5% Computational Bottlenecks — Offload the Hot Kernel, Keep 95% Untouched
                </h1>
                <p className="nmk-section-sub">
                  22 inner-loop bottlenecks where 5% of source code consumes 90%+ of wall-clock
                  compute, how that isolated block is offloaded, and the measured resolution.
                </p>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-labelledby="nmk-bottlenecks-caption"
                className="nmk-table-region"
              >
                <table className="nmk-table nmk-tall-table">
                  <caption id="nmk-bottlenecks-caption">
                    Inner-Loop 5% Computational Bottlenecks, Targeted Cloud GPU Offload, and Wall-Clock Resolution
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Workload &amp; 95/5 Split</th>
                      <th scope="col">The 5% Consuming Wall-Clock</th>
                      <th scope="col">How We Offload &amp; Resolve Just That 5%</th>
                      <th scope="col">Measured Resolution</th>
                    </tr>
                  </thead>
                  <tbody>
                    {COMPUTATIONAL_BOTTLENECKS.map((row) => (
                      <tr key={row.workload}>
                        <th scope="row">
                          {row.workload}
                          <span className="nmk-row-role">{row.hostSplit}</span>
                        </th>
                        <td data-label="The 5% Bottleneck" className="nmk-failure-cell">
                          {row.bottleneck}
                        </td>
                        <td data-label="Targeted 5% Offload" className="nmk-unified-cell">
                          {row.offload}
                        </td>
                        <td data-label="Measured Resolution" className="nmk-achieved-cell">
                          {row.resolution}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <>
          {/* 1. Lead & Numerical Unification Matrix */}
          <section className="nmk-hero-grid" aria-label="System overview">
            <div className="nmk-panel">
              <div>
                <h1 className="nmk-headline">
                  Numerak is a distinct, zero-drift numerical system and pure native GPU
                  runtime — an arbitrarily precise, high-performance computing backend for the
                  most rigorous tasks.
                </h1>
                <p className="nmk-lead">
                  <strong>Numerak is not a glue platform.</strong> Forward simulation, exact
                  function inversion, formal verification, linear-time constrained optimization, and
                  multi-turn state dynamics are unified numerically inside a single model and
                  computed at any scale in parallel over GPUs in the cloud — resolving in one
                  runtime what compiled array languages, SMT provers, MIP solvers, and logic
                  engines each cover only in isolation.
                </p>
              </div>

              <div className="nmk-pillars">
                <div className="nmk-pillar">
                  <div className="nmk-pillar-title">Arbitrary Precision</div>
                  <p className="nmk-pillar-text">
                    Zero floating-point drift even on severely ill-conditioned conservation laws.
                  </p>
                </div>
                <div className="nmk-pillar">
                  <div className="nmk-pillar-title">Theta(M) &amp; O(1) GPU Scale</div>
                  <p className="nmk-pillar-text">
                    Linear-time non-crossing multi-layer routing, global optimality floors, and O(1) live updates.
                  </p>
                </div>
                <div className="nmk-pillar">
                  <div className="nmk-pillar-title">Adaptive DynamicRange</div>
                  <p className="nmk-pillar-text">
                    Offload isolated blocks with domains that auto-slide outward and zoom inward on GPU.
                  </p>
                </div>
              </div>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby="nmk-unification-caption"
              className="nmk-table-region"
            >
              <table className="nmk-table">
                <caption id="nmk-unification-caption">
                  Numerical Unification Across Computational Regimes
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Runtime</th>
                    <th scope="col">Forward Compute</th>
                    <th scope="col">Inversion (y &rarr; x)</th>
                    <th scope="col">Conservation</th>
                    <th scope="col">Optimization</th>
                    <th scope="col">Proof &amp; Bugs</th>
                  </tr>
                </thead>
                <tbody>
                  {UNIFICATION_ROWS.map((row) => (
                    <tr
                      key={row.channel}
                      className={row.isNumerak ? 'nmk-row-numerak' : undefined}
                    >
                      <th scope="row">
                        {row.channel}
                        <span className="nmk-row-role">{row.role}</span>
                      </th>
                      <td
                        data-label="Forward Compute"
                        className={`nmk-cell-${row.forward.state}`}
                      >
                        {row.forward.text}
                      </td>
                      <td
                        data-label="Inversion (y -> x)"
                        className={`nmk-cell-${row.invert.state}`}
                      >
                        {row.invert.text}
                      </td>
                      <td
                        data-label="Conservation"
                        className={`nmk-cell-${row.conserve.state}`}
                      >
                        {row.conserve.text}
                      </td>
                      <td
                        data-label="Optimization"
                        className={`nmk-cell-${row.optimize.state}`}
                      >
                        {row.optimize.text}
                      </td>
                      <td
                        data-label="Proof & Bugs"
                        className={`nmk-cell-${row.verify.state}`}
                      >
                        {row.verify.text}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="nmk-table-footbar">
                <a
                  href={buildPageHref('failures')}
                  className="nmk-table-footlink"
                  onClick={(e) => navigateToPage(e, 'failures')}
                >
                  Stack failure modes &rarr;
                </a>
                <a
                  href={buildPageHref('bottlenecks')}
                  className="nmk-table-footlink"
                  onClick={(e) => navigateToPage(e, 'bottlenecks')}
                >
                  The 5% bottlenecks &rarr;
                </a>
              </div>
            </div>
          </section>

          <PeriwinkleDivider spaced />

          {/* 2. Specific Industry Use Cases & Game Workloads */}
          <section id="workloads" aria-labelledby="workloads-heading">
            <div className="nmk-section-head">
              <h2 className="nmk-section-title" id="workloads-heading">
                Workloads &amp; Problem Classes
              </h2>
              <p className="nmk-section-sub">
                Rigorous industrial, physical, combinatorial, and adversarial problems unified on
                one numerical backend.
              </p>
            </div>

            <div className="nmk-domains-grid">
              {WORKLOAD_DOMAINS.map((dom) => (
                <article key={dom.title} className="nmk-domain-card">
                  <div className="nmk-domain-top">
                    <h3 className="nmk-domain-title">{dom.title}</h3>
                    <span className="nmk-domain-methods">{dom.methods}</span>
                  </div>
                  <p className="nmk-domain-detail">{dom.detail}</p>
                </article>
              ))}
            </div>
          </section>

          <PeriwinkleDivider spaced />

          {/* 3. Benchmarks — Choose by Problem Space or by Baseline Language */}
          <section id="benchmarks" aria-labelledby="benchmarks-heading">
            <div className="nmk-section-head">
              <h2 className="nmk-section-title" id="benchmarks-heading">
                Verified Benchmarks
              </h2>
              <p className="nmk-section-sub">
                Measured 4.3-minute (257.8s) industrial gauntlet against native -O3 -mcpu=native
                IEEE-754 real64 baselines. Filter by problem space or by language stack.
              </p>
            </div>

            <div className="nmk-bench-card">
              <div className="nmk-bench-toolbar">
                <div className="nmk-pivot-group" role="group" aria-label="Benchmark view pivot">
                  <span className="nmk-pivot-label">View by:</span>
                  <button
                    type="button"
                    className="nmk-pivot-btn"
                    data-active={benchPivot === 'problem' ? 'true' : 'false'}
                    onClick={() => setBenchPivot('problem')}
                  >
                    Problem Space
                  </button>
                  <button
                    type="button"
                    className="nmk-pivot-btn"
                    data-active={benchPivot === 'language' ? 'true' : 'false'}
                    onClick={() => setBenchPivot('language')}
                  >
                    Language &amp; Baseline
                  </button>
                </div>

                <div className="nmk-bench-summary">
                  <span className="nmk-chip nmk-chip-accent">10 / 10 Tracks Won</span>
                  <span className="nmk-chip">Peak Speedup: 8,445x+</span>
                  <span className="nmk-chip">Conservation Drift: 0</span>
                </div>
              </div>

              <div
                className="nmk-tablist"
                role="tablist"
                aria-label="Benchmark filter categories"
              >
                {benchAxes.map((ax) => {
                  const selected = ax.id === activeBenchAxis.id
                  return (
                    <button
                      key={ax.id}
                      ref={(el) => {
                        benchTabRefs.current[ax.id] = el
                      }}
                      id={`bench-tab-${ax.id}`}
                      type="button"
                      role="tab"
                      className="nmk-tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setActiveBenchId(ax.id)}
                      onKeyDown={(e) =>
                        handleRovingTabKey(
                          e,
                          benchAxes,
                          activeBenchAxis.id,
                          setActiveBenchId,
                          benchTabRefs
                        )
                      }
                    >
                      {ax.label}
                    </button>
                  )
                })}
              </div>

              <p className="nmk-bench-note">{activeBenchAxis.note}</p>

              <div
                tabIndex={0}
                role="region"
                aria-labelledby={`bench-tab-${activeBenchAxis.id}`}
                className="nmk-table-region"
                style={{ border: 'none', borderRadius: 0 }}
              >
                <table className="nmk-table">
                  <thead>
                    <tr>
                      <th scope="col">Workload &amp; Scale</th>
                      <th scope="col">Method</th>
                      <th scope="col">Compiled Baseline (-O3 real64)</th>
                      <th scope="col">Unified GPU Runtime</th>
                      <th scope="col">Measured Advantage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleBenchmarks.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">
                          {row.workload}
                          <span className="nmk-bench-scale">{row.scale}</span>
                        </th>
                        <td data-label="Method">
                          <span className="nmk-bench-method">{row.method}</span>
                        </td>
                        <td data-label="Compiled Baseline (-O3 real64)" className="nmk-cell-partial">
                          {row.baseline}
                        </td>
                        <td data-label="Unified GPU Runtime" className="nmk-cell-yes">
                          {row.runtime}
                        </td>
                        <td data-label="Measured Advantage">
                          <span className="nmk-bench-adv">{row.advantage}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <PeriwinkleDivider spaced />

          {/* 4. Overview of the Six SDK Methods & How They Are Modulated */}
          <section id="methods" aria-labelledby="methods-heading">
            <div className="nmk-section-head">
              <h2 className="nmk-section-title" id="methods-heading">
                Six SDK Methods &amp; Modulation Axes
              </h2>
              <p className="nmk-section-sub">
                Identical across Python, Fortran 2018, Rust, C/C++, TypeScript, and the Process
                DSL. Select any method to inspect its call pattern.
              </p>
            </div>

            <div className="nmk-methods-grid">
              {SIX_METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="nmk-method-card"
                  data-active={activeMethod === m.id ? 'true' : 'false'}
                  onClick={() => handleCardJump(m.id)}
                >
                  <div>
                    <div className="nmk-method-head">
                      <span className="nmk-method-idx">{m.index}</span>
                      <span className="nmk-method-name">{m.name}</span>
                    </div>
                    <p className="nmk-method-desc">{m.purpose}</p>
                  </div>
                  <div className="nmk-method-mod">
                    <strong>Modulated by:</strong> {m.modulation}
                  </div>
                </button>
              ))}
            </div>
          </section>

          <PeriwinkleDivider spaced />

          {/* 5. Bidirectional Code Examples */}
          <section id="examples" ref={examplesRef} aria-labelledby="examples-heading">
            <div className="nmk-section-head">
              <h2 className="nmk-section-title" id="examples-heading">
                Write the Forward Routine Once. Modulate Direction at the Call Site.
              </h2>
              <p className="nmk-section-sub">
                Inputs and outputs act as symmetric ports; pin known values and assign domains to
                unknowns.
              </p>
            </div>

            <div className="nmk-examples-layout">
              <div className="nmk-code-card">
                <div
                  className="nmk-tablist"
                  role="tablist"
                  aria-label="Host programming language"
                >
                  {HOST_LANGUAGES.map((lang) => {
                    const selected = lang.id === langObj.id
                    return (
                      <button
                        key={lang.id}
                        ref={(el) => {
                          langTabRefs.current[lang.id] = el
                        }}
                        id={`lang-tab-${lang.id}`}
                        type="button"
                        role="tab"
                        className="nmk-tab"
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => setActiveLang(lang.id)}
                        onKeyDown={(e) =>
                          handleRovingTabKey(
                            e,
                            HOST_LANGUAGES,
                            langObj.id,
                            setActiveLang,
                            langTabRefs
                          )
                        }
                      >
                        {lang.label}
                      </button>
                    )
                  })}
                </div>

                <div role="tabpanel" aria-labelledby={`lang-tab-${langObj.id}`}>
                  <div className="nmk-code-header">
                    <span className="nmk-code-filename">
                      1. Forward Kernel · {langObj.forwardTitle}
                    </span>
                    <div style={{ display: 'inline-flex', gap: '0.45rem', alignItems: 'center' }}>
                      <span className="nmk-chip nmk-chip-accent">{langObj.badge}</span>
                      <CopyButton text={langObj.forwardCode} />
                    </div>
                  </div>
                  <p className="nmk-code-note">{langObj.note}</p>
                  <pre className="nmk-pre">
                    <code>{langObj.forwardCode}</code>
                  </pre>
                </div>
              </div>

              <div className="nmk-code-card">
                <div
                  className="nmk-tablist"
                  role="tablist"
                  aria-label="SDK method"
                >
                  {SIX_METHODS.map((m) => {
                    const selected = m.id === activeMethod
                    return (
                      <button
                        key={m.id}
                        ref={(el) => {
                          methodTabRefs.current[m.id] = el
                        }}
                        id={`method-tab-${m.id}`}
                        type="button"
                        role="tab"
                        className="nmk-tab"
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => setActiveMethod(m.id)}
                        onKeyDown={(e) =>
                          handleRovingTabKey(
                            e,
                            SIX_METHODS,
                            activeMethod,
                            setActiveMethod,
                            methodTabRefs
                          )
                        }
                      >
                        {m.index} {m.name}
                      </button>
                    )
                  })}
                </div>

                <div role="tabpanel" aria-labelledby={`method-tab-${activeMethod}`}>
                  <div className="nmk-tabpanel-inner">
                    <h3 className="nmk-example-heading">{methodEx.heading}</h3>
                    <p className="nmk-example-caption">{methodEx.caption}</p>

                    <div className="nmk-io-grid">
                      <div className="nmk-subbox">
                        <div className="nmk-subbox-bar">
                          <span>2. Modulated Call ({langObj.label})</span>
                          <CopyButton text={callSnippet} />
                        </div>
                        <pre className="nmk-pre">
                          <code>{callSnippet}</code>
                        </pre>
                      </div>

                      <div className="nmk-subbox">
                        <div className="nmk-subbox-bar">
                          <span>3. Deterministic Verdict</span>
                          <CopyButton text={methodEx.result} />
                        </div>
                        <pre className="nmk-pre">
                          <code>{methodEx.result}</code>
                        </pre>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <PeriwinkleDivider spaced />

          {/* 6. MCP Agent Integration */}
          <section id="mcp" aria-labelledby="mcp-heading">
            <div className="nmk-section-head">
              <h2 className="nmk-section-title" id="mcp-heading">
                Available via MCP for Autonomous Agents
              </h2>
              <p className="nmk-section-sub">
                Direct Model Context Protocol access to all six cloud GPU methods for coding,
                verification, logistics, and game-planning agents.
              </p>
            </div>

            <div className="nmk-mcp-grid">
              <div className="nmk-panel">
                <div>
                  <h3 className="nmk-domain-title" style={{ marginBlockEnd: '0.45rem' }}>
                    Deterministic Cloud GPU Tools Instead of Hallucinated Math
                  </h3>
                  <p className="nmk-lead" style={{ marginBlockEnd: '0.6rem' }}>
                    Connect any MCP-capable agent directly to the cloud GPU endpoint.
                    Agents submit extracted code blocks or Process and Game DSL specs to
                    <strong> numerak_compile</strong>, <strong>numerak_solve</strong>,
                    <strong> numerak_verify</strong>, <strong>numerak_optimize</strong>,
                    <strong> numerak_step</strong>, and <strong>numerak_certify</strong> —
                    receiving exact counterexamples, zero-drift conservation witnesses,
                    crossover-free multi-layer routes, global optimality floor bounds, and SHA-256
                    certificates in a single tool turn.
                  </p>
                </div>
                <div className="nmk-lang-strip">
                  <span className="nmk-chip nmk-chip-accent">numerak_compile</span>
                  <span className="nmk-chip nmk-chip-accent">numerak_solve</span>
                  <span className="nmk-chip nmk-chip-accent">numerak_verify</span>
                  <span className="nmk-chip nmk-chip-accent">numerak_optimize</span>
                  <span className="nmk-chip nmk-chip-accent">numerak_step</span>
                  <span className="nmk-chip nmk-chip-accent">numerak_certify</span>
                </div>
              </div>

              <div className="nmk-mcp-snips">
                <div className="nmk-subbox">
                  <div className="nmk-subbox-bar">
                    <span>mcp_config.json</span>
                    <CopyButton text={MCP_CONFIG_SNIPPET} />
                  </div>
                  <pre className="nmk-pre">
                    <code>{MCP_CONFIG_SNIPPET}</code>
                  </pre>
                </div>

                <div className="nmk-subbox">
                  <div className="nmk-subbox-bar">
                    <span>Agent Tool Invocation</span>
                    <CopyButton text={MCP_TOOLS_SUMMARY} />
                  </div>
                  <pre className="nmk-pre">
                    <code>{MCP_TOOLS_SUMMARY}</code>
                  </pre>
                </div>
              </div>
            </div>
          </section>
            </>
          )}
        </main>

        <footer className="nmk-footer">
          <span>NUMERAK · Pure Native GPU · Arbitrarily Precise Computational Backend</span>
          <span>compile · solve · verify · optimize · step · certify · MCP</span>
        </footer>
      </div>
    </div>
  )
}
