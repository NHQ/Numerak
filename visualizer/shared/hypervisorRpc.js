/**
 * Numerak Hypervisor Bidirectional RPC Bridge (v1)
 *
 * Transport-agnostic RPC protocol allowing the standalone Golden Dynamic CSP Hypervisor UI
 * (`visualizer/react-apps/hypervisor-viz/`) to be loaded by ANY other Numerak UI via:
 *   1. Embedded <iframe> / native <dialog> (`window.postMessage`)
 *   2. Separate browser tab / popup window (`BroadcastChannel` + `window.opener`)
 *   3. Direct in-process React component props (`onApplyConfig` / `initialCallerConfig`)
 *
 * Protocol Envelope:
 *   {
 *     protocol: 'numerak-hypervisor-rpc/v1',
 *     sessionId: string,
 *     sender: 'caller' | 'hypervisor',
 *     type: string,
 *     payload: object,
 *     ts: number
 *   }
 */

export const HYPERVISOR_PROTOCOL = 'numerak-hypervisor-rpc/v1'
export const HYPERVISOR_CHANNEL_NAME = 'numerak-hypervisor-rpc'

export const RPC_MSG = {
  // Caller -> Hypervisor
  HELLO: 'HELLO',
  ATTACH_CONFIG: 'ATTACH_CONFIG',
  SET_AXIS_LOCKS: 'SET_AXIS_LOCKS',
  START_SOLVE: 'START_SOLVE',
  STEP_EPOCH: 'STEP_EPOCH',
  EXPAND_TILE: 'EXPAND_TILE',
  STOP_SOLVE: 'STOP_SOLVE',
  REQUEST_SNAPSHOT: 'REQUEST_SNAPSHOT',
  // Hypervisor -> Caller
  READY: 'READY',
  ACK: 'ACK',
  SNAPSHOT: 'SNAPSHOT',
  APPLY_CONFIG: 'APPLY_CONFIG'
}

export function generateSessionId(prefix = 'hv') {
  const rnd = Math.floor(Math.random() * 0xFFFFFF).toString(16).padStart(6, '0')
  return `${prefix}-${Date.now().toString(36)}-${rnd}`
}

export function parseHypervisorQuery(search = typeof window !== 'undefined' ? window.location.search : '') {
  const params = new URLSearchParams(search || '')
  return {
    sessionId: params.get('session') || 'default',
    embed: params.get('embed') === '1' || params.get('embed') === 'true',
    callerName: params.get('caller') || null,
    autoStart: params.get('autostart') === '1'
  }
}

export function buildHypervisorUrl(basePath = '/examples/hypervisor-viz-app/', {
  sessionId = 'default',
  embed = false,
  callerName = 'Neural Graph Studio'
} = {}) {
  const params = new URLSearchParams()
  if (sessionId) params.set('session', sessionId)
  if (embed) params.set('embed', '1')
  if (callerName) params.set('caller', callerName)
  return `${basePath}?${params.toString()}`
}

function isValidRpcEnvelope(data, sessionId, expectedSender) {
  if (!data || typeof data !== 'object') return false
  if (data.protocol !== HYPERVISOR_PROTOCOL) return false
  if (expectedSender && data.sender !== expectedSender) return false
  if (sessionId && data.sessionId && data.sessionId !== sessionId && sessionId !== '*') return false
  return typeof data.type === 'string'
}

/**
 * Host side: runs inside the standalone Hypervisor UI (`hypervisor-viz`).
 * Accepts commands & caller config over postMessage (parent/opener) and BroadcastChannel,
 * and pushes live snapshots and solved config patches back to connected caller UIs.
 */
export class HypervisorRpcHost {
  constructor({ sessionId = 'default', handlers = {} } = {}) {
    this.sessionId = sessionId
    this.handlers = handlers
    this.peerWindow = null
    this.peerOrigin = '*'
    this.connectedCallerName = null
    this.transport = 'standalone'
    this._bc = null
    this._onWindowMsg = null
    this._destroyed = false

    this._initTransports()
  }

  _initTransports() {
    if (typeof window === 'undefined') return

    if (window.parent && window.parent !== window) {
      this.peerWindow = window.parent
      this.transport = 'iframe-postMessage'
    } else if (window.opener && !window.opener.closed) {
      this.peerWindow = window.opener
      this.transport = 'popup-postMessage'
    }

    this._onWindowMsg = (ev) => {
      if (this._destroyed) return
      const data = ev.data
      if (!isValidRpcEnvelope(data, this.sessionId, 'caller')) return
      if (ev.source && ev.source !== window) {
        this.peerWindow = ev.source
        this.peerOrigin = ev.origin && ev.origin !== 'null' ? ev.origin : '*'
        if (this.transport === 'standalone') this.transport = 'postMessage'
      }
      this._dispatchIncoming(data)
    }
    window.addEventListener('message', this._onWindowMsg)

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this._bc = new BroadcastChannel(HYPERVISOR_CHANNEL_NAME)
        this._bc.onmessage = (ev) => {
          if (this._destroyed) return
          const data = ev.data
          if (!isValidRpcEnvelope(data, this.sessionId, 'caller')) return
          if (this.transport === 'standalone') this.transport = 'BroadcastChannel'
          this._dispatchIncoming(data)
        }
      } catch {
        this._bc = null
      }
    }
  }

  _dispatchIncoming(msg) {
    if (msg.payload?.callerName) {
      this.connectedCallerName = msg.payload.callerName
    }
    const fn = this.handlers[msg.type] || this.handlers.onMessage
    if (typeof fn === 'function') {
      fn(msg.payload || {}, msg)
    }
  }

  send(type, payload = {}) {
    if (this._destroyed) return
    const env = {
      protocol: HYPERVISOR_PROTOCOL,
      sessionId: this.sessionId,
      sender: 'hypervisor',
      type,
      payload,
      ts: Date.now()
    }
    if (this.peerWindow && typeof this.peerWindow.postMessage === 'function') {
      try {
        this.peerWindow.postMessage(env, this.peerOrigin || '*')
      } catch {
        // Ignore cross-origin window teardown errors
      }
    }
    if (this._bc) {
      try {
        this._bc.postMessage(env)
      } catch {
        // Ignore closed channel
      }
    }
  }

  announceReady(capabilities = {}) {
    this.send(RPC_MSG.READY, {
      sessionId: this.sessionId,
      transport: this.transport,
      capabilities
    })
  }

  pushSnapshot(snapshot) {
    this.send(RPC_MSG.SNAPSHOT, { snapshot })
  }

  pushSolvedConfig(config, meta = {}) {
    this.send(RPC_MSG.APPLY_CONFIG, { config, ...meta })
  }

  destroy() {
    this._destroyed = true
    if (typeof window !== 'undefined' && this._onWindowMsg) {
      window.removeEventListener('message', this._onWindowMsg)
    }
    if (this._bc) {
      try { this._bc.close() } catch { /* ignore */ }
      this._bc = null
    }
    this.peerWindow = null
  }
}

/**
 * Client side: imported by ANY caller UI (such as `neural-graph-viz`) to connect to
 * a standalone or embedded Hypervisor, submit its config + parameter locks, and
 * receive live telemetry & solved parameter updates back over RPC.
 */
export class HypervisorRpcClient {
  constructor({
    sessionId = 'default',
    callerName = 'Numerak Caller UI',
    onReady = null,
    onSnapshot = null,
    onApplyConfig = null
  } = {}) {
    this.sessionId = sessionId
    this.callerName = callerName
    this.onReady = onReady
    this.onSnapshot = onSnapshot
    this.onApplyConfig = onApplyConfig
    this.targetWindow = null
    this.connected = false
    this._bc = null
    this._onWindowMsg = null
    this._destroyed = false

    this._initTransports()
  }

  _initTransports() {
    if (typeof window === 'undefined') return
    this._onWindowMsg = (ev) => {
      if (this._destroyed) return
      const data = ev.data
      if (!isValidRpcEnvelope(data, this.sessionId, 'hypervisor')) return
      this._handleIncoming(data)
    }
    window.addEventListener('message', this._onWindowMsg)

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this._bc = new BroadcastChannel(HYPERVISOR_CHANNEL_NAME)
        this._bc.onmessage = (ev) => {
          if (this._destroyed) return
          const data = ev.data
          if (!isValidRpcEnvelope(data, this.sessionId, 'hypervisor')) return
          this._handleIncoming(data)
        }
      } catch {
        this._bc = null
      }
    }
  }

  attachTargetWindow(win) {
    this.targetWindow = win || null
    this.send(RPC_MSG.HELLO, { callerName: this.callerName })
  }

  _handleIncoming(msg) {
    this.connected = true
    if (msg.type === RPC_MSG.READY && typeof this.onReady === 'function') {
      this.onReady(msg.payload || {}, msg)
    } else if (msg.type === RPC_MSG.SNAPSHOT && typeof this.onSnapshot === 'function') {
      this.onSnapshot(msg.payload?.snapshot || null, msg)
    } else if (msg.type === RPC_MSG.APPLY_CONFIG && typeof this.onApplyConfig === 'function') {
      this.onApplyConfig(msg.payload?.config || null, msg.payload || {}, msg)
    }
  }

  send(type, payload = {}) {
    if (this._destroyed) return
    const env = {
      protocol: HYPERVISOR_PROTOCOL,
      sessionId: this.sessionId,
      sender: 'caller',
      type,
      payload: { callerName: this.callerName, ...payload },
      ts: Date.now()
    }
    if (this.targetWindow && typeof this.targetWindow.postMessage === 'function') {
      try {
        this.targetWindow.postMessage(env, '*')
      } catch {
        // Ignore detached target window
      }
    }
    if (this._bc) {
      try {
        this._bc.postMessage(env)
      } catch {
        // Ignore closed channel
      }
    }
  }

  attachConfig(config, { axisLocks = null, preset = 'standard' } = {}) {
    this.send(RPC_MSG.ATTACH_CONFIG, { config, axisLocks, preset })
  }

  setAxisLocks(locks) {
    this.send(RPC_MSG.SET_AXIS_LOCKS, { locks })
  }

  startSolve(opts = {}) {
    this.send(RPC_MSG.START_SOLVE, opts)
  }

  stepEpoch() {
    this.send(RPC_MSG.STEP_EPOCH, {})
  }

  expandTile() {
    this.send(RPC_MSG.EXPAND_TILE, {})
  }

  stopSolve() {
    this.send(RPC_MSG.STOP_SOLVE, {})
  }

  requestSnapshot() {
    this.send(RPC_MSG.REQUEST_SNAPSHOT, {})
  }

  destroy() {
    this._destroyed = true
    if (typeof window !== 'undefined' && this._onWindowMsg) {
      window.removeEventListener('message', this._onWindowMsg)
    }
    if (this._bc) {
      try { this._bc.close() } catch { /* ignore */ }
      this._bc = null
    }
    this.targetWindow = null
  }
}
