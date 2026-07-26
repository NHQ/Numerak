import React, { useEffect } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { useGoldenTrainer } from './hooks/useGoldenTrainer';
import './index.css';

function App() {
  const trainer = useGoldenTrainer();

  // Initialize on mount
  useEffect(() => {
    trainer.initialize();
  }, []); // eslint-disable-line

  return (
    <div className="dashboard-container">
      <div className="header-panel glass-panel">
        <div>
          <h1 style={{ color: 'var(--accent-gold)' }}>Golden Network Visualizer</h1>
          <p style={{ color: 'var(--text-secondary)', margin: '4px 0 0 0' }}>
            Phase 8: Tanh Approximation via Mixed-Domain Backprop
          </p>
        </div>
        <div>
          <button 
            className="btn-primary"
            onClick={trainer.isTraining ? trainer.stopTraining : trainer.startTraining}
            style={{ background: trainer.isTraining ? 'var(--accent-purple)' : undefined }}
          >
            {trainer.isTraining ? 'Stop Training' : 'Train Network'}
          </button>
        </div>
      </div>

      <div className="controls-panel glass-panel">
        <h3>Metaparameters</h3>
        
        <div className="control-group">
          <label>Target Type</label>
          <select 
            value={trainer.targetType} 
            onChange={e => trainer.setTargetType(e.target.value)}
            disabled={trainer.isTraining}
            style={{ width: '100%', padding: '4px', background: 'var(--bg-dark)', color: 'white', border: '1px solid var(--border-color)', borderRadius: '4px' }}
          >
            <option value="tanh">Tanh S-Curve</option>
            <option value="sine">Sine Wave</option>
            <option value="random">Random Polynomial</option>
          </select>
        </div>

        <div className="control-group">
          <label>Learning Rate (Denominator)</label>
          <input 
            type="number" 
            value={trainer.lrVal} 
            onChange={e => trainer.setLrVal(parseInt(e.target.value))}
            min="2" max="10"
            disabled={trainer.isTraining}
          />
          <small style={{ color: 'var(--text-secondary)' }}>F_{trainer.lrVal}</small>
        </div>

        <div className="control-group">
          <label>Epochs</label>
          <input 
            type="number" 
            value={trainer.maxEpochs} 
            onChange={e => trainer.setMaxEpochs(parseInt(e.target.value))}
            min="1" max="1000"
            disabled={trainer.isTraining}
          />
        </div>

        <div className="control-group">
          <label>Compute Batch Size (Epochs/frame)</label>
          <input 
            type="number" 
            value={trainer.batchSize} 
            onChange={e => trainer.setBatchSize(parseInt(e.target.value))}
            min="1" max="100"
            disabled={trainer.isTraining}
          />
        </div>

        <div className="control-group">
          <label>UI Delay (ms)</label>
          <input 
            type="range" 
            value={trainer.uiDelay} 
            onChange={e => trainer.setUiDelay(parseInt(e.target.value))}
            min="0" max="1000" step="50"
            disabled={trainer.isTraining}
          />
          <div style={{ textAlign: 'right', fontSize: '0.9rem' }}>{trainer.uiDelay}ms</div>
        </div>

        <div className="control-group">
          <label>Input X Complexity (Random Roots)</label>
          <input 
            type="number" 
            value={trainer.inputVal} 
            onChange={e => trainer.setInputVal(parseInt(e.target.value))}
            min="1" max="100"
            disabled={trainer.isTraining}
          />
        </div>

        <div className="control-group">
          <label>Initial Phi (Root Index)</label>
          <input 
            type="number" 
            value={trainer.phiStartVal} 
            onChange={e => trainer.setPhiStartVal(parseInt(e.target.value))}
            min="2" max="20"
            disabled={trainer.isTraining}
          />
        </div>

        <div className="control-group">
          <label>Target Amplitude (G-Ordinal Index)</label>
          <input 
            type="number" 
            value={trainer.amplitude} 
            onChange={e => trainer.setAmplitude(parseInt(e.target.value))}
            min="2" max="2000" step="1"
            disabled={trainer.isTraining}
          />
        </div>

        <div className="control-group">
          <label>Target Resolution (Steps)</label>
          <input 
            type="range" 
            value={trainer.numSteps} 
            onChange={e => trainer.setNumSteps(parseInt(e.target.value))}
            min="10" max="100"
            disabled={trainer.isTraining}
          />
          <div style={{ textAlign: 'right', fontSize: '0.9rem' }}>{trainer.numSteps}</div>
        </div>
      </div>

      <div className="visualization-panel">
        <div className="chart-container glass-panel">
          <h3>Geometric Shape Evaluation</h3>
          <div style={{ flex: 1, marginTop: '16px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trainer.chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                <XAxis dataKey="step" stroke="var(--text-secondary)" />
                <YAxis stroke="var(--text-secondary)" />
                <Tooltip 
                  contentStyle={{ backgroundColor: 'var(--bg-dark)', borderColor: 'var(--border-color)' }}
                />
                <Legend />
                <Line type="monotone" dataKey="Target" stroke="var(--accent-gold)" strokeWidth={3} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="Output" stroke="var(--accent-blue)" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="Input" stroke="var(--accent-purple)" strokeWidth={1} strokeDasharray="5 5" dot={false} opacity={0.5} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="metrics-container">
          <div className="metric-box">
            <h4 style={{ color: 'var(--text-secondary)' }}>Epoch</h4>
            <div className="metric-value">{trainer.epoch} / {trainer.maxEpochs}</div>
          </div>
          
          <div className="metric-box" style={{ flex: 2 }}>
            <h4 style={{ color: 'var(--text-secondary)' }}>Edge Grammar (Φ)</h4>
            <div className="metric-value" style={{ fontSize: '1.5rem', color: 'var(--accent-blue)', wordBreak: 'break-all', whiteSpace: 'normal', maxHeight: '100px', overflowY: 'auto' }}>
              {trainer.currentPhiStr}
            </div>
          </div>

          <div className="chart-container glass-panel" style={{ flex: 2, padding: '12px' }}>
            <h4 style={{ fontSize: '0.9rem', margin: '0 0 8px 0' }}>Loss History</h4>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trainer.lossHistory}>
                <XAxis dataKey="epoch" hide />
                <YAxis domain={['auto', 'auto']} hide />
                <Tooltip contentStyle={{ backgroundColor: 'var(--bg-dark)' }} />
                <Line type="monotone" dataKey="loss" stroke="#ef4444" strokeWidth={2} dot={true} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
