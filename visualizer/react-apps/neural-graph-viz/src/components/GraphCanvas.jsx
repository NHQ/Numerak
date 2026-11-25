import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { ACTIVATION_OPTIONS, HIDDEN_ACTIVATION_OPTIONS } from '../graphSchema.js'

const NODE_HEIGHT_BASE = 144

function computePortPos(node, portId, isOutput) {
  const x = isOutput ? node.x + node.width : node.x
  const list = isOutput ? node.outputs : node.inputs
  const idx = Math.max(0, list.findIndex((p) => p.id === portId))
  const y = node.y + 52 + idx * 24
  return { x, y }
}

function makeBezierPath(p1, p2, kind) {
  if (kind === 'feedback') {
    // Route feedback loop gracefully underneath the row-2 nodes back up to Layer 1
    const dropY = Math.max(p1.y, p2.y) + 128
    return `M ${p1.x} ${p1.y} C ${p1.x + 70} ${p1.y + 50}, ${p1.x + 20} ${dropY}, ${(p1.x + p2.x) * 0.5} ${dropY} S ${p2.x - 90} ${p2.y + 60}, ${p2.x} ${p2.y}`
  }
  const dx = p2.x - p1.x
  if (dx >= 24) {
    const c = Math.max(48, dx * 0.45)
    return `M ${p1.x} ${p1.y} C ${p1.x + c} ${p1.y}, ${p2.x - c} ${p2.y}, ${p2.x} ${p2.y}`
  }
  // Row-wrap smooth S-curve (Row 1 right -> Row 2 left)
  const midY = (p1.y + p2.y) * 0.5 + 14
  return `M ${p1.x} ${p1.y} C ${p1.x + 85} ${p1.y}, ${p1.x + 85} ${midY}, ${(p1.x + p2.x) * 0.5} ${midY} S ${p2.x - 85} ${p2.y}, ${p2.x} ${p2.y}`
}

export default function GraphCanvas({
  graph,
  config,
  selectedNodeId,
  onSelectNode,
  onUpdateConfig,
  isTraining,
  activePulse,
  liveSnap
}) {
  const [positions, setPositions] = useState({})
  const [pan, setPan] = useState({ x: 14, y: 12 })
  const [zoom, setZoom] = useState(0.92)
  const dragRef = useRef(null)
  const stageRef = useRef(null)

  // Reset custom positions cleanly when graph topology (node ids) changes
  const topoKey = useMemo(() => graph.nodes.map((n) => n.id).join('|'), [graph.nodes])
  const defaultNodesRef = useRef(graph.nodes)
  defaultNodesRef.current = graph.nodes
  useEffect(() => {
    const next = {}
    for (const n of defaultNodesRef.current) next[n.id] = { x: n.x, y: n.y }
    setPositions(next)
  }, [topoKey])

  const positionedNodes = useMemo(() => (
    graph.nodes.map((n) => {
      const p = positions[n.id]
      return p ? { ...n, x: p.x, y: p.y } : n
    })
  ), [graph.nodes, positions])

  const nodeMap = useMemo(() => {
    const m = new Map()
    for (const n of positionedNodes) m.set(n.id, n)
    return m
  }, [positionedNodes])

  const connectedEdges = useMemo(() => {
    if (!selectedNodeId) return new Set()
    const s = new Set()
    for (const e of graph.edges) {
      if (e.from === selectedNodeId || e.to === selectedNodeId) s.add(e.id)
    }
    return s
  }, [graph.edges, selectedNodeId])

  const handleStagePointerDown = useCallback((e) => {
    if (e.target.closest('.ng-node')) return
    dragRef.current = {
      type: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }, [pan])

  const handleNodePointerDown = useCallback((e, node) => {
    if (e.target.closest('button') || e.target.closest('select')) return
    e.stopPropagation()
    onSelectNode(node.id, node.inspectorTab)
    dragRef.current = {
      type: 'node',
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: node.x,
      origY: node.y
    }
    stageRef.current?.setPointerCapture(e.pointerId)
  }, [onSelectNode])

  const handlePointerMove = useCallback((e) => {
    const d = dragRef.current
    if (!d) return
    const dx = (e.clientX - d.startX) / zoom
    const dy = (e.clientY - d.startY) / zoom
    if (d.type === 'pan') {
      setPan({ x: d.origX + (e.clientX - d.startX), y: d.origY + (e.clientY - d.startY) })
    } else if (d.type === 'node') {
      setPositions((prev) => ({
        ...prev,
        [d.nodeId]: { x: Math.round(d.origX + dx), y: Math.round(d.origY + dy) }
      }))
    }
  }, [zoom])

  const handlePointerUp = useCallback(() => {
    dragRef.current = null
  }, [])

  const handleResetView = () => {
    const next = {}
    for (const n of graph.nodes) next[n.id] = { x: n.x, y: n.y }
    setPositions(next)
    setPan({ x: 14, y: 12 })
    setZoom(0.92)
  }

  return (
    <div className="ng-canvas-shell">
      <div className="ng-canvas-toolbar">
        <div className="ng-canvas-title-wrap">
          <span className="ng-canvas-tag">COMPUTE GRAPH CANVAS</span>
          <span className="ng-canvas-hint">Drag nodes or pan background &middot; Click any node to edit parameters &middot; Toggle activations inline</span>
        </div>
        <div className="ng-canvas-actions">
          <button type="button" className="ng-mini-btn" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))}>-</button>
          <span className="ng-zoom-readout">{Math.round(zoom * 100)}%</span>
          <button type="button" className="ng-mini-btn" onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)))}>+</button>
          <button type="button" className="ng-mini-btn" onClick={handleResetView}>Fit Graph</button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`ng-canvas-stage ${isTraining ? 'is-training' : ''}`}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          className="ng-world"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
        >
          {/* SVG Connectors Layer */}
          <svg
            className="ng-edges-svg"
            width={Math.max(1400, ...positionedNodes.map((n) => n.x + n.width + 180))}
            height={Math.max(760, ...positionedNodes.map((n) => n.y + 300))}
            aria-hidden="true"
          >
            <defs>
              <marker id="arrow-fwd" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#f2cc60" />
              </marker>
              <marker id="arrow-spec" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#39c5cf" />
              </marker>
              <marker id="arrow-fb" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#bc8cff" />
              </marker>
            </defs>

            {graph.edges.map((edge) => {
              const src = nodeMap.get(edge.from)
              const dst = nodeMap.get(edge.to)
              if (!src || !dst) return null
              const p1 = computePortPos(src, edge.fromPort, true)
              const p2 = computePortPos(dst, edge.toPort, false)
              const d = makeBezierPath(p1, p2, edge.kind)
              const isHi = connectedEdges.has(edge.id)
              const stroke = edge.kind === 'feedback'
                ? '#bc8cff'
                : edge.kind === 'spectral'
                  ? '#39c5cf'
                  : '#f2cc60'
              const marker = edge.kind === 'feedback'
                ? 'url(#arrow-fb)'
                : edge.kind === 'spectral'
                  ? 'url(#arrow-spec)'
                  : 'url(#arrow-fwd)'
              return (
                <g key={edge.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeOpacity={isHi ? 0.92 : 0.44}
                    strokeWidth={isHi ? 3 : 2}
                    strokeDasharray={edge.kind === 'feedback' ? '6 5' : undefined}
                    markerEnd={marker}
                  />
                  {(isTraining || activePulse) && (
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={3}
                      strokeOpacity={0.9}
                      className={`ng-edge-pulse ${edge.kind === 'feedback' ? 'rev' : ''}`}
                    />
                  )}
                </g>
              )
            })}
          </svg>

          {/* Interactive Draggable Nodes Layer */}
          {positionedNodes.map((node) => {
            const selected = node.id === selectedNodeId
            const actVal = node.activationKey ? config[node.activationKey] : null
            const actList = node.allowNone ? HIDDEN_ACTIVATION_OPTIONS : ACTIVATION_OPTIONS
            const liveBadge = node.id === 'golay_out' && liveSnap
              ? `Pred ${liveSnap.predictedClass} (${liveSnap.golayStatus})`
              : null

            return (
              <div
                key={node.id}
                className={`ng-node cat-${node.category} ${selected ? 'selected' : ''}`}
                style={{ left: node.x, top: node.y, width: node.width, minHeight: NODE_HEIGHT_BASE }}
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectNode(node.id, node.inspectorTab)
                  }
                }}
              >
                <div className="ng-node-head">
                  <span className={`ng-node-dot cat-${node.category}`} />
                  <div className="ng-node-titles">
                    <div className="ng-node-title">{node.title}</div>
                    <div className="ng-node-sub">{node.subtitle}</div>
                  </div>
                </div>

                <div className="ng-node-ports">
                  <div className="ng-port-col left">
                    {node.inputs.map((pt) => (
                      <div key={pt.id} className="ng-port-row">
                        <span className="ng-port-pin in" />
                        <span className="ng-port-lbl">{pt.label}</span>
                      </div>
                    ))}
                  </div>
                  <div className="ng-port-col right">
                    {node.outputs.map((pt) => (
                      <div key={pt.id} className="ng-port-row">
                        <span className="ng-port-lbl">{pt.label}</span>
                        <span className="ng-port-pin out" />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Direct inline Activation Switcher anywhere an activation lives */}
                {node.activationKey && (
                  <div className="ng-node-act-strip">
                    <span className="ng-act-lbl">Activation</span>
                    <div className="ng-act-pills">
                      {actList.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`ng-act-pill ${actVal === opt.id ? 'active' : ''}`}
                          title={opt.desc}
                          onClick={(e) => {
                            e.stopPropagation()
                            onUpdateConfig({ [node.activationKey]: opt.id })
                          }}
                        >
                          {opt.short}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="ng-node-metrics">
                  {node.metrics.map((m) => (
                    <div key={m.k} className="ng-node-metric">
                      <span>{m.k}</span>
                      <strong>{m.v}</strong>
                    </div>
                  ))}
                  {liveBadge && (
                    <div className="ng-node-live">{liveBadge}</div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
