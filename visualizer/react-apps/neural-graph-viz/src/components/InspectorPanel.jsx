import React from 'react'
import { FIB_I32 } from '../../../../../deep_learning/GoldenBoltzmann.js'
import { ACTIVATION_OPTIONS, HIDDEN_ACTIVATION_OPTIONS, ARCH_PRESETS } from '../graphSchema.js'

const TABS = [
  { id: 'activations', label: 'Activations' },
  { id: 'training', label: 'Training' },
  { id: 'mlp', label: 'MLP & Arch' },
  { id: 'weights', label: 'Weight Size' },
  { id: 'golden', label: 'Golden & FWHT' }
]

const BATCH_CHOICES = [32, 64, 128, 256, 512, 1024, 2048]
const HIDDEN_CHOICES = [64, 128, 192, 256, 384, 512]
const TOKEN_CH_CHOICES = [8, 12, 16, 24, 32, 48]
const DIRTY_SLOT_CHOICES = [2, 4, 6, 8, 12, 16]
const BM_H_CHOICES = [1568, 3136, 6272]
const SLOT_BUCKET_LABELS = ['0L', '1L', '2L', '3-4L', '5-8L', '9-16L']
const MID_DIM_KEYS = ['hiddenDim2', 'hiddenDim3', 'hiddenDim4', 'hiddenDim5']
const MID_ACT_KEYS = ['hiddenActivation2', 'hiddenActivation3', 'hiddenActivation4', 'hiddenActivation5']

function ActivationRow({ label, hint, value, onChange, disabled = false, allowNone = false }) {
  const opts = allowNone ? HIDDEN_ACTIVATION_OPTIONS : ACTIVATION_OPTIONS
  return (
    <div className={`ng-ctrl-block ${disabled ? 'is-dim' : ''}`}>
      <div className="ng-ctrl-head">
        <span className="ng-ctrl-label">{label}</span>
        <span className="ng-ctrl-val">{opts.find((o) => o.id === value)?.label}</span>
      </div>
      {hint && <div className="ng-ctrl-hint">{hint}</div>}
      <div className="ng-seg-row">
        {opts.map((opt) => (
          <button
            key={opt.id}
            type="button"
            disabled={disabled}
            className={`ng-seg-btn ${value === opt.id ? 'active' : ''}`}
            onClick={() => onChange(opt.id)}
          >
            {opt.short}
          </button>
        ))}
      </div>
    </div>
  )
}

function FibSlider({ label, ord, min, max, onChange, hint }) {
  return (
    <label className="ng-slider-field">
      <div className="ng-ctrl-head">
        <span className="ng-ctrl-label">{label}</span>
        <span className="ng-ctrl-val">F_{ord} = {FIB_I32[ord].toLocaleString()}</span>
      </div>
      <input
        type="range"
        className="ng-range"
        min={min}
        max={max}
        value={ord}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <span className="ng-ctrl-hint">{hint}</span>}
    </label>
  )
}

export default function InspectorPanel({
  activeTab,
  onSelectTab,
  config,
  onUpdateConfig,
  datasetStatus,
  onLoadFullLocalIdx,
  meta,
  telemetry,
  isTraining
}) {
  const isDeform = config.arch === 'deform_2d'
  const isTape = config.arch === 'tape_1d'
  const isBm = config.arch === 'unified_bm'
  const isDirect10 = config.outputHeadMode === 'direct10'
  const numLayers = isBm ? 1 : Math.max(1, Math.min(5, config.numLayers | 0))
  const hasKan = !isBm && Boolean(config.enableKanQkv || (isDeform && config.kanBeforeDeform))

  return (
    <aside className="ng-inspector">
      <div className="ng-insp-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeTab === t.id}
            className={`ng-tab-btn ${activeTab === t.id ? 'active' : ''}`}
            onClick={() => onSelectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="ng-insp-body">
        {/* TAB 1: ACTIVATIONS EVERYWHERE + GOLDEN RELU CAP */}
        {activeTab === 'activations' && (
          <div className="ng-param-stack">
            <div className="ng-sec-hdr">Pure-Integer Activation Selector (Every Site)</div>
            <ActivationRow
              label="Feature Torus Q=K=V"
              hint={config.useCurvature ? '2nd-derivative curvature kernel' : 'Bypassed (enable in MLP & Arch tab)'}
              value={config.featureActivation}
              disabled={!config.useCurvature}
              onChange={(v) => onUpdateConfig({ featureActivation: v })}
            />
            <ActivationRow
              label="Hidden Layer 1 (h1)"
              hint="Select None (Linear) when feeding signed pre-activations into KAN-QKV"
              value={config.hiddenActivation}
              disabled={isBm}
              allowNone
              onChange={(v) => onUpdateConfig({ hiddenActivation: v })}
            />
            {!isBm && Array.from({ length: numLayers - 1 }, (_, k) => {
              const key = MID_ACT_KEYS[k]
              return (
                <ActivationRow
                  key={key}
                  label={`Hidden Layer ${k + 2} (h${k + 2})`}
                  hint={`Deep MLP layer ${k + 2} (None passes signed values into downstream KAN-QKV)`}
                  value={config[key]}
                  allowNone
                  onChange={(v) => onUpdateConfig({ [key]: v })}
                />
              )
            })}
            <ActivationRow
              label="KAN-QKV Attention"
              hint="16x16 inter-token attention score normalization (Golden Softmax recommended)"
              value={config.attnActivation}
              disabled={!hasKan}
              onChange={(v) => onUpdateConfig({ attnActivation: v })}
            />
            <ActivationRow
              label={isDirect10 ? 'Direct 10-Class Output Head' : 'Golay-24 Output Head'}
              hint={isDirect10
                ? '10-class margin hinge, Base-Phi cross-entropy, or one-vs-all Golden Sigmoid'
                : '24-bit Golay margin hinge, 10-class Golden Softmax, or 24-bit Golden Sigmoid'}
              value={config.outputActivation}
              onChange={(v) => onUpdateConfig({ outputActivation: v })}
            />

            <div className="ng-sec-hdr">Golden ReLU Cone Ceiling & Temperature</div>
            <FibSlider
              label="ReLU Cone Ceiling (F_k)"
              ord={config.reluCapOrd}
              min={8}
              max={16}
              onChange={(v) => onUpdateConfig({ reluCapOrd: v })}
              hint="Golden upper bound clamp(z, 0, F_k) replacing binary 256 (F_13 = 233 default)"
            />
            <label className="ng-check-row">
              <input
                type="checkbox"
                checked={config.learnReluCap}
                disabled={isBm}
                onChange={(e) => onUpdateConfig({ learnReluCap: e.target.checked })}
              />
              <span>Learnable Per-Layer Golden Cap (Integer PACT)</span>
            </label>
            {telemetry?.layerCaps && (
              <div className="ng-ctrl-hint">
                Live GPU caps: {telemetry.layerCaps.map((c, i) => `L${i + 1}=${c}`).join(' | ')}
              </div>
            )}
            <FibSlider
              label="Activation Temperature (Tau)"
              ord={config.activationTauOrd}
              min={3}
              max={15}
              onChange={(v) => onUpdateConfig({ activationTauOrd: v })}
              hint="Scale denominator for Golden Softmax attention & Golden Sigmoid (F_3=2 .. F_15=610)"
            />
          </div>
        )}

        {/* TAB 2: TRAINING, BATCH & EPOCH PARAMS */}
        {activeTab === 'training' && (
          <div className="ng-param-stack">
            <div className="ng-sec-hdr">Dataset & Persistent GPU Pool</div>
            <div className="ng-seg-row">
              <button
                type="button"
                className={`ng-seg-btn ${config.dataset === 'mnist' ? 'active' : ''}`}
                disabled={isTraining}
                onClick={() => onUpdateConfig({ dataset: 'mnist', useOctaveSeam: false, tapeStride: 392 })}
              >
                Digit MNIST
              </button>
              <button
                type="button"
                className={`ng-seg-btn ${config.dataset === 'fashion' ? 'active' : ''}`}
                disabled={isTraining}
                onClick={() => onUpdateConfig({ dataset: 'fashion', useOctaveSeam: true, tapeStride: 512 })}
              >
                Fashion-MNIST
              </button>
            </div>

            <div className="ng-ds-box">
              <div className="ng-kv-row">
                <span>Loaded Pool</span>
                <strong>{datasetStatus.label}</strong>
              </div>
              <button
                type="button"
                className="ng-secondary-btn"
                disabled={isTraining || datasetStatus.loadingFull}
                onClick={onLoadFullLocalIdx}
              >
                {datasetStatus.loadingFull ? 'Streaming Full 60k/10k IDX...' : 'Load Full 60k / 10k Local IDX'}
              </button>
              {datasetStatus.fullNote && <div className="ng-ctrl-hint">{datasetStatus.fullNote}</div>}
            </div>

            <div className="ng-sec-hdr">Batch & Epoch Schedule</div>
            <label className="ng-slider-field">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Epochs</span>
                <span className="ng-ctrl-val">{config.epochs}</span>
              </div>
              <input
                type="range"
                className="ng-range"
                min={1}
                max={32}
                value={config.epochs}
                disabled={isBm}
                onChange={(e) => onUpdateConfig({ epochs: Number(e.target.value) })}
              />
            </label>

            <div className="ng-ctrl-block">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Batch Size (Multi-Batch GPU Ring)</span>
                <span className="ng-ctrl-val">{config.batchSize}</span>
              </div>
              <div className="ng-chip-grid">
                {BATCH_CHOICES.map((b) => (
                  <button
                    key={b}
                    type="button"
                    disabled={isBm}
                    className={`ng-chip ${config.batchSize === b ? 'active' : ''}`}
                    onClick={() => onUpdateConfig({ batchSize: b })}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            <label className="ng-slider-field">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Training Samples Cap</span>
                <span className="ng-ctrl-val">{config.maxTrainSamples.toLocaleString()}</span>
              </div>
              <input
                type="range"
                className="ng-range"
                min={500}
                max={datasetStatus.maxAvailable}
                step={500}
                value={Math.min(config.maxTrainSamples, datasetStatus.maxAvailable)}
                onChange={(e) => onUpdateConfig({ maxTrainSamples: Number(e.target.value) })}
              />
            </label>

            <div className="ng-ctrl-block">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Annealing Schedule</span>
              </div>
              <select
                className="ng-select"
                value={config.scheduleMode}
                disabled={isBm}
                onChange={(e) => {
                  const m = e.target.value
                  onUpdateConfig({
                    scheduleMode: m,
                    enableFwhtSpectral: m === 'fwht_hybrid' || m === 'fwht_finetune' || m === 'fwht_standalone'
                  })
                }}
              >
                <option value="fwht_hybrid">FWHT Hybrid Combo (Standalone -&gt; Spectral Lock)</option>
                <option value="fwht_standalone">FWHT Standalone (Zero Epoch Schedule)</option>
                <option value="fwht_finetune">FWHT Spectral Fine-Tuner (Base + Delta)</option>
                <option value="three_stage">3-Stage Hand-Tuned Golden Anneal</option>
                <option value="constant">Constant Fibonacci Divisors</option>
              </select>
            </div>

            <label className="ng-check-row">
              <input
                type="checkbox"
                checked={config.autoKeepBestVal}
                disabled={isBm}
                onChange={(e) => onUpdateConfig({ autoKeepBestVal: e.target.checked })}
              />
              <span>Auto-Keep Best ValAccuracy Checkpoint (GPU Snapshot)</span>
            </label>

            <div className="ng-ctrl-block">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Weight Initialization Generator</span>
              </div>
              <div className="ng-seg-row">
                <button
                  type="button"
                  className={`ng-seg-btn ${config.initMode === 'murmur' ? 'active' : ''}`}
                  onClick={() => onUpdateConfig({ initMode: 'murmur' })}
                >
                  Murmur3 Hash
                </button>
                <button
                  type="button"
                  className={`ng-seg-btn ${config.initMode === 'golden_kronecker' ? 'active' : ''}`}
                  onClick={() => onUpdateConfig({ initMode: 'golden_kronecker' })}
                >
                  Kronecker-Phi
                </button>
              </div>
            </div>

            <label className="ng-slider-field">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Deterministic Seed</span>
                <span className="ng-ctrl-val">{config.seed}</span>
              </div>
              <input
                type="number"
                className="ng-num-input"
                value={config.seed}
                onChange={(e) => onUpdateConfig({ seed: Number(e.target.value) || 1597 })}
              />
            </label>
          </div>
        )}

        {/* TAB 3: MLP, DEPTH & ARCHITECTURE PARAMS */}
        {activeTab === 'mlp' && (
          <div className="ng-param-stack">
            <div className="ng-sec-hdr">Model Architecture Preset</div>
            <div className="ng-preset-list">
              {ARCH_PRESETS.map((pr) => (
                <button
                  key={pr.id}
                  type="button"
                  className={`ng-preset-btn ${config.arch === pr.id ? 'active' : ''}`}
                  disabled={isTraining}
                  onClick={() => onUpdateConfig({ arch: pr.id })}
                >
                  <div className="ng-preset-top">
                    <strong>{pr.label}</strong>
                    <span className="ng-preset-badge">{pr.badge}</span>
                  </div>
                  <span className="ng-preset-desc">{pr.summary}</span>
                </button>
              ))}
            </div>

            <div className="ng-sec-hdr">Output Head (Optional Golay-24 ECC)</div>
            <div className="ng-ctrl-block">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Classification Output Head</span>
                <span className="ng-ctrl-val">{isDirect10 ? 'Direct 10-Class' : 'Golay-24 ECC'}</span>
              </div>
              <div className="ng-seg-row">
                <button
                  type="button"
                  className={`ng-seg-btn ${isDirect10 ? 'active' : ''}`}
                  onClick={() => onUpdateConfig({ outputHeadMode: 'direct10' })}
                >
                  Direct 10-Class
                </button>
                <button
                  type="button"
                  className={`ng-seg-btn ${!isDirect10 ? 'active' : ''}`}
                  onClick={() => onUpdateConfig({ outputHeadMode: 'golay24' })}
                >
                  Golay-24 ECC
                </button>
              </div>
              <div className="ng-ctrl-hint">
                {isDirect10
                  ? 'Direct 10 integer class logits (faster, no 24-bit codeword bottleneck).'
                  : 'Projects into 24-bit Golay (24,12,d=8) codewords allowing up to 3-bit error correction.'}
              </div>
            </div>

            <div className="ng-sec-hdr">Optional Input Feature Nodes</div>
            <label className="ng-check-row">
              <input
                type="checkbox"
                checked={config.useCurvature}
                onChange={(e) => onUpdateConfig({ useCurvature: e.target.checked })}
              />
              <span>4x14x14 Torus Q=K=V Curvature Node (+784 bits)</span>
            </label>
            {config.dataset === 'fashion' && (
              <label className="ng-check-row">
                <input
                  type="checkbox"
                  checked={config.useOctaveSeam}
                  onChange={(e) => onUpdateConfig({ useOctaveSeam: e.target.checked })}
                />
                <span>Multi-Octave Grayscale Seam Plane (+784 bits)</span>
              </label>
            )}

            {!isBm && (
              <>
                <div className="ng-sec-hdr">Composable Transformer & Deep MLP Stack</div>
                <label className="ng-check-row">
                  <input
                    type="checkbox"
                    checked={config.enableKanQkv}
                    onChange={(e) => onUpdateConfig({ enableKanQkv: e.target.checked })}
                  />
                  <span>Enable 16-Token KAN-QKV Self-Attention (GPU Backprop)</span>
                </label>
                {config.enableKanQkv && (
                  <label className="ng-check-row">
                    <input
                      type="checkbox"
                      checked={config.kanMultiHeadRope !== false}
                      onChange={(e) => onUpdateConfig({ kanMultiHeadRope: e.target.checked })}
                    />
                    <span>4-Head Parallel + Pisano-RoPE (Lucas / P5 / P7 / Chirality)</span>
                  </label>
                )}
                {config.enableKanQkv && numLayers > 1 && (
                  <>
                    <label className="ng-check-row">
                      <input
                        type="checkbox"
                        checked={config.kanBetweenLayers}
                        onChange={(e) => onUpdateConfig({ kanBetweenLayers: e.target.checked })}
                      />
                      <span>Inter-Layer KAN-QKV Between Every MLP Layer</span>
                    </label>
                    <label className="ng-check-row">
                      <input
                        type="checkbox"
                        checked={config.kanAfterFinal}
                        onChange={(e) => onUpdateConfig({ kanAfterFinal: e.target.checked })}
                      />
                      <span>Post-Top KAN-QKV After Final Hidden Layer</span>
                    </label>
                  </>
                )}

                <div className="ng-ctrl-block">
                  <div className="ng-ctrl-head">
                    <span className="ng-ctrl-label">Hidden MLP Depth</span>
                    <span className="ng-ctrl-val">{numLayers} Layer{numLayers > 1 ? 's' : ''}</span>
                  </div>
                  <div className="ng-seg-row">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`ng-seg-btn ${numLayers === n ? 'active' : ''}`}
                        onClick={() => onUpdateConfig({ numLayers: n })}
                      >
                        {n}L
                      </button>
                    ))}
                  </div>
                </div>

                {!isDeform && (
                  <div className="ng-ctrl-block">
                    <div className="ng-ctrl-head">
                      <span className="ng-ctrl-label">Layer 1 Stem Width (H1)</span>
                      <span className="ng-ctrl-val">{config.hiddenDim}</span>
                    </div>
                    <div className="ng-chip-grid">
                      {HIDDEN_CHOICES.map((h) => (
                        <button
                          key={h}
                          type="button"
                          className={`ng-chip ${config.hiddenDim === h ? 'active' : ''}`}
                          onClick={() => onUpdateConfig({ hiddenDim: h })}
                        >
                          {h}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {Array.from({ length: numLayers - 1 }, (_, k) => {
                  const key = MID_DIM_KEYS[k]
                  return (
                    <label key={key} className="ng-slider-field">
                      <div className="ng-ctrl-head">
                        <span className="ng-ctrl-label">Hidden Layer {k + 2} Width (H{k + 2})</span>
                        <span className="ng-ctrl-val">{config[key]}</span>
                      </div>
                      <input
                        type="range"
                        className="ng-range"
                        min={32}
                        max={512}
                        step={16}
                        value={config[key]}
                        onChange={(e) => onUpdateConfig({ [key]: Number(e.target.value) })}
                      />
                    </label>
                  )
                })}
              </>
            )}

            {isTape && (
              <>
                <div className="ng-sec-hdr">1D Overlap Tape Geometry</div>
                <label className="ng-slider-field">
                  <div className="ng-ctrl-head">
                    <span className="ng-ctrl-label">Tape Stride</span>
                    <span className="ng-ctrl-val">{config.tapeStride} cells</span>
                  </div>
                  <input
                    type="range"
                    className="ng-range"
                    min={128}
                    max={784}
                    step={32}
                    value={config.tapeStride}
                    onChange={(e) => onUpdateConfig({ tapeStride: Number(e.target.value) })}
                  />
                </label>
                <label className="ng-check-row">
                  <input
                    type="checkbox"
                    checked={config.learnOffsets}
                    onChange={(e) => onUpdateConfig({ learnOffsets: e.target.checked })}
                  />
                  <span>Learnable Integer Tape Offsets (+-{config.maxOffsetDisp})</span>
                </label>
              </>
            )}

            {isDeform && (
              <>
                <div className="ng-sec-hdr">2D Deformable Spatial Tokens</div>
                <label className="ng-check-row">
                  <input
                    type="checkbox"
                    checked={config.kanBeforeDeform}
                    onChange={(e) => onUpdateConfig({ kanBeforeDeform: e.target.checked })}
                  />
                  <span>KAN-QKV Before 2D Patches (Dynamic Per-Image Offsets)</span>
                </label>
                <div className="ng-ctrl-block">
                  <div className="ng-ctrl-head">
                    <span className="ng-ctrl-label">Channels per Token (16 x C)</span>
                    <span className="ng-ctrl-val">16 x {config.tokenChannels} = {16 * config.tokenChannels}</span>
                  </div>
                  <div className="ng-chip-grid">
                    {TOKEN_CH_CHOICES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`ng-chip ${config.tokenChannels === c ? 'active' : ''}`}
                        onClick={() => onUpdateConfig({ tokenChannels: c })}
                      >
                        C={c}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="ng-check-row">
                  <input
                    type="checkbox"
                    checked={config.learnGeometry}
                    onChange={(e) => onUpdateConfig({ learnGeometry: e.target.checked })}
                  />
                  <span>Learnable 2D Centers & Stride (cx, cy, s)</span>
                </label>
                <label className="ng-slider-field">
                  <div className="ng-ctrl-head">
                    <span className="ng-ctrl-label">Max Center Tether</span>
                    <span className="ng-ctrl-val">{config.maxCenterDisp >= 14 ? 'Untethered (Full 28x28)' : `+-${config.maxCenterDisp} px`}</span>
                  </div>
                  <input
                    type="range"
                    className="ng-range"
                    min={1}
                    max={14}
                    value={config.maxCenterDisp}
                    onChange={(e) => onUpdateConfig({ maxCenterDisp: Number(e.target.value) })}
                  />
                </label>
              </>
            )}

            {isBm && (
              <div className="ng-ctrl-block">
                <div className="ng-ctrl-head">
                  <span className="ng-ctrl-label">Boltzmann Open-State Slots (H)</span>
                  <span className="ng-ctrl-val">{config.bmHiddenSize}</span>
                </div>
                <div className="ng-seg-row">
                  {BM_H_CHOICES.map((h) => (
                    <button
                      key={h}
                      type="button"
                      className={`ng-seg-btn ${config.bmHiddenSize === h ? 'active' : ''}`}
                      onClick={() => onUpdateConfig({ bmHiddenSize: h })}
                    >
                      H={h}
                    </button>
                  ))}
                </div>
                <div className="ng-ctrl-hint">Imprinted GPU banks are automatically cached per dataset & H size.</div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: WEIGHT SIZE & MULTI-LIMB DIRTY DORF GRAMMAR */}
        {activeTab === 'weights' && (
          <div className="ng-param-stack">
            <div className="ng-sec-hdr">Multi-Word Dirty Dorf Cell Grammar (vec4 u32)</div>
            <div className="ng-ctrl-block">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Fibonacci Limbs per Cell (Slots)</span>
                <span className="ng-ctrl-val">{config.dirtySlots} limbs / cell</span>
              </div>
              <div className="ng-chip-grid">
                {DIRTY_SLOT_CHOICES.map((sl) => (
                  <button
                    key={sl}
                    type="button"
                    className={`ng-chip ${config.dirtySlots === sl ? 'active' : ''}`}
                    onClick={() => onUpdateConfig({ dirtySlots: sl })}
                  >
                    {sl}L
                  </button>
                ))}
              </div>
            </div>

            <FibSlider
              label="Max Limb Magnitude Cap (L_inf)"
              ord={config.maxWeightOrd}
              min={6}
              max={24}
              onChange={(v) => onUpdateConfig({ maxWeightOrd: v })}
              hint="Low cap (F_6=8 .. F_10=55) acts as strict pure-integer weight regularization"
            />

            <div className="ng-ctrl-block">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Sparse Init Density</span>
                <span className="ng-ctrl-val">1 / {config.initDensity} active</span>
              </div>
              <div className="ng-seg-row">
                {[{ v: 2, l: '50% (1/2)' }, { v: 4, l: '25% (1/4)' }, { v: 8, l: '12.5% (1/8)' }].map((d) => (
                  <button
                    key={d.v}
                    type="button"
                    className={`ng-seg-btn ${config.initDensity === d.v ? 'active' : ''}`}
                    onClick={() => onUpdateConfig({ initDensity: d.v })}
                  >
                    {d.l}
                  </button>
                ))}
              </div>
            </div>

            <div className="ng-sec-hdr">Partial Morphing Step Caps</div>
            <label className="ng-check-row">
              <input
                type="checkbox"
                checked={config.stepCapTaper}
                onChange={(e) => onUpdateConfig({ stepCapTaper: e.target.checked })}
              />
              <span>Auto-Taper Step Cap Across Depth (N -&gt; N-1 -&gt; ... -&gt; 2)</span>
            </label>
            <label className="ng-slider-field">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Layer 1 Starting Step Cap</span>
                <span className="ng-ctrl-val">F_{config.stepCapL1} = {FIB_I32[config.stepCapL1]}</span>
              </div>
              <input type="range" className="ng-range" min={2} max={5} value={config.stepCapL1} onChange={(e) => onUpdateConfig({ stepCapL1: Number(e.target.value) })} />
            </label>
            <label className="ng-slider-field">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Output Head Step Cap</span>
                <span className="ng-ctrl-val">F_{config.stepCapL2} = {FIB_I32[config.stepCapL2]}</span>
              </div>
              <input type="range" className="ng-range" min={2} max={5} value={config.stepCapL2} onChange={(e) => onUpdateConfig({ stepCapL2: Number(e.target.value) })} />
            </label>

            {meta && (
              <div className="ng-stat-card">
                <div className="ng-kv-row"><span>Total Weight Cells</span><strong>{meta.totalCells.toLocaleString()}</strong></div>
                <div className="ng-kv-row"><span>GPU Unified Memory</span><strong>{(meta.vramBytes / (1024 * 1024)).toFixed(2)} MB</strong></div>
                {telemetry?.slotHist && (
                  <div className="ng-slot-bars">
                    <span className="ng-ctrl-hint">Dirty Limb Occupancy (Sampled 4096 Cells)</span>
                    {telemetry.slotHist.map((cnt, k) => {
                      const pct = Math.round((cnt * 100) / Math.max(1, telemetry.slotHist.reduce((a, b) => a + b, 0)))
                      return (
                        <div key={k} className="ng-mini-bar-row">
                          <span>{SLOT_BUCKET_LABELS[k] || `${k}L`}</span>
                          <div className="ng-mini-bar-track"><div className="ng-mini-bar-fill" style={{ width: `${pct}%` }} /></div>
                          <strong>{pct}%</strong>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: GOLDEN NUMEROLOGY & FWHT SPECTRAL PARAMS */}
        {activeTab === 'golden' && (
          <div className="ng-param-stack">
            <div className="ng-sec-hdr">Golden Margin & Fibonacci Divisors</div>
            <FibSlider label={isDirect10 ? 'Logit Target Margin' : 'Golay Target Margin'} ord={config.targetMarginOrd} min={12} max={19} onChange={(v) => onUpdateConfig({ targetMarginOrd: v })} />
            <FibSlider label="Layer 1..N Grad Divisor" ord={config.gradDivL1Ord} min={12} max={18} onChange={(v) => onUpdateConfig({ gradDivL1Ord: v })} />
            <FibSlider label="Output Head Grad Divisor" ord={config.gradDivL2Ord} min={13} max={19} onChange={(v) => onUpdateConfig({ gradDivL2Ord: v })} />
            {hasKan && (
              <FibSlider label="KAN Spline Grad Divisor" ord={config.gradDivKanOrd} min={16} max={25} onChange={(v) => onUpdateConfig({ gradDivKanOrd: v })} />
            )}
            {isDeform && (
              <>
                <FibSlider label="2D Center Divisor (cx,cy)" ord={config.gradDivPosOrd} min={24} max={30} onChange={(v) => onUpdateConfig({ gradDivPosOrd: v })} />
                <FibSlider label="2D Stride Divisor" ord={config.gradDivStrideOrd} min={25} max={31} onChange={(v) => onUpdateConfig({ gradDivStrideOrd: v })} />
              </>
            )}

            <div className="ng-sec-hdr">FWHT-16 Spectral & Output Head Control</div>
            <div className="ng-ctrl-block">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Output Head Mode</span>
                <span className="ng-ctrl-val">{isDirect10 ? 'Direct 10-Class' : 'Golay-24 ECC'}</span>
              </div>
              <div className="ng-seg-row">
                <button type="button" className={`ng-seg-btn ${isDirect10 ? 'active' : ''}`} onClick={() => onUpdateConfig({ outputHeadMode: 'direct10' })}>Direct 10-Class</button>
                <button type="button" className={`ng-seg-btn ${!isDirect10 ? 'active' : ''}`} onClick={() => onUpdateConfig({ outputHeadMode: 'golay24' })}>Golay-24 ECC</button>
              </div>
            </div>
            <label className="ng-check-row">
              <input
                type="checkbox"
                checked={config.enableFwhtSpectral}
                onChange={(e) => onUpdateConfig({ enableFwhtSpectral: e.target.checked })}
              />
              <span>Enable GPU 16-pt FWHT Spectral Control</span>
            </label>
            <label className={`ng-check-row ${!isDeform ? 'is-dim' : ''}`}>
              <input
                type="checkbox"
                checked={config.geomAutoBrake}
                disabled={!isDeform}
                onChange={(e) => onUpdateConfig({ geomAutoBrake: e.target.checked })}
              />
              <span>Auto-Brake 2D Geometry {isDeform ? '(Active on 2D Deformable)' : '(2D Deformable only)'}</span>
            </label>
            <label className={`ng-check-row ${isDirect10 ? 'is-dim' : ''}`}>
              <input
                type="checkbox"
                checked={config.golayEccEnabled}
                disabled={isDirect10}
                onChange={(e) => onUpdateConfig({ golayEccEnabled: e.target.checked })}
              />
              <span>Golay (24, 12, d=8) Syndrome Decode {isDirect10 ? '(Bypassed in Direct-10)' : ''}</span>
            </label>

            <div className="ng-ctrl-block">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Spectral Brake Range (+-Delta Ord)</span>
                <span className="ng-ctrl-val">+-{config.maxDeltaOrd} Fib step</span>
              </div>
              <div className="ng-seg-row">
                <button type="button" className={`ng-seg-btn ${config.maxDeltaOrd === 1 ? 'active' : ''}`} onClick={() => onUpdateConfig({ maxDeltaOrd: 1 })}>+-1 (Phi)</button>
                <button type="button" className={`ng-seg-btn ${config.maxDeltaOrd === 2 ? 'active' : ''}`} onClick={() => onUpdateConfig({ maxDeltaOrd: 2 })}>+-2 (Phi^2)</button>
              </div>
            </div>

            <label className="ng-slider-field">
              <div className="ng-ctrl-head">
                <span className="ng-ctrl-label">Brake Vote Hysteresis</span>
                <span className="ng-ctrl-val">{config.weightBrakeThreshold} windows</span>
              </div>
              <input type="range" className="ng-range" min={12} max={72} step={4} value={config.weightBrakeThreshold} onChange={(e) => onUpdateConfig({ weightBrakeThreshold: Number(e.target.value) })} />
            </label>

            {telemetry?.spectral && (
              <div className="ng-stat-card">
                <div className="ng-kv-row"><span>Out Dual-Sketch Coh</span><strong>{telemetry.spectral.l2.meanCohPct}% (d={telemetry.spectral.l2.meanDelta >= 0 ? '+' : ''}{telemetry.spectral.l2.meanDelta})</strong></div>
                <div className="ng-kv-row"><span>L1 Filter Coh / Wig</span><strong>{telemetry.spectral.l1.meanCohPct}% / {telemetry.spectral.l1.wiggling} leaf</strong></div>
                {isDeform && telemetry.stats && (
                  <div className="ng-kv-row"><span>2D Shifts / Brakes</span><strong>c:{telemetry.stats.centerShifts} s:{telemetry.stats.strideShifts} brk:{telemetry.stats.geomBrakes}</strong></div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
