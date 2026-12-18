import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { generateQrMatrix, buildQrSvgPath } from './qrCodeSvg.js';

function bytesToHex(bytes, maxBytes = bytes.length) {
  const lim = Math.min(bytes.length, maxBytes);
  let out = '';
  for (let i = 0; i < lim; i++) out += bytes[i].toString(16).padStart(2, '0');
  return bytes.length > lim ? `${out}...` : out;
}

function hexToBytes(hex) {
  const clean = String(hex || '').replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomRoomCode() {
  const raw = new Uint8Array(5);
  globalThis.crypto.getRandomValues(raw);
  return 'phi-' + Array.from(raw, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomSeedHex32() {
  const raw = new Uint8Array(32);
  globalThis.crypto.getRandomValues(raw);
  return bytesToHex(raw, 32);
}

function readUrlBootstrapConfig() {
  if (typeof window === 'undefined') {
    return { role: 'desktop', room: 'phi-demo01', mode: 'symmetric_chat', seedHex: randomSeedHex32(), autoStart: false };
  }
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  const roleParam = params.get('role');
  const role = roleParam === 'mobile' || (!roleParam && uaMobile) ? 'mobile' : 'desktop';
  const room = params.get('room') || randomRoomCode();
  const modeParam = params.get('mode');
  const mode = ['symmetric_chat', 'fhe_chat', 'fhe_calc'].includes(modeParam) ? modeParam : 'symmetric_chat';
  const seedFromHash = hashParams.get('seed');
  const seedHex = seedFromHash && seedFromHash.length === 64 ? seedFromHash : randomSeedHex32();
  const autoStart = role === 'mobile' || params.get('autostart') === '1';
  return { role, room, mode, seedHex, autoStart };
}

export function CryptoFheNode({
  forcedRole = null,
  forcedRoom = null,
  forcedMode = null,
  forcedSeedHex = null,
  embeddedTwin = false,
  uidPrefix = 'main'
}) {
  const initCfg = useMemo(() => readUrlBootstrapConfig(), []);
  const role = forcedRole || initCfg.role;
  const isMobileRole = role === 'mobile';

  const [roomId, setRoomId] = useState(forcedRoom || initCfg.room);
  const [seedHex, setSeedHex] = useState(forcedSeedHex || initCfg.seedHex);
  const [selectedMode, setSelectedMode] = useState(forcedMode || initCfg.mode);
  const [started, setStarted] = useState(Boolean(embeddedTwin || initCfg.autoStart));
  const [backend, setBackend] = useState('js'); // Mobile always boots pure-JS; Desktop can switch JS <-> WebGPU
  const [gpuAvailable, setGpuAvailable] = useState(false);
  const [gpuStatusMsg, setGpuStatusMsg] = useState(
    isMobileRole
      ? 'Pure-JS Mobile Bootstrap active (0 KB WGSL loaded). Tap "Probe WebGPU" to test mobile GPU support.'
      : 'Pure-JS Engine ready. Toggle to WebGPU at any time.'
  );
  const [bootstrapInfo, setBootstrapInfo] = useState({ tier: 'unloaded', wgslLoaded: false });

  const [lanIps, setLanIps] = useState([]);
  const [selectedHost, setSelectedHost] = useState('');
  const [showTwin, setShowTwin] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState('');

  // Chat state (Symmetric & FHE Bidirectional Chat)
  const [chatInput, setChatInput] = useState('');
  const [relayShiftDelta, setRelayShiftDelta] = useState(0);
  const [messages, setMessages] = useState([]);

  // FHE Calculator state (Strict Asymmetric Client / Blind-Host Delegation)
  const [calcX, setCalcX] = useState('21');
  const [calcY, setCalcY] = useState('13');
  const [calcOp, setCalcOp] = useState('mul'); // add | sub | mul | square | poly2
  const [polyC2, setPolyC2] = useState('3');
  const [polyC1, setPolyC1] = useState('-5');
  const [polyC0, setPolyC0] = useState('11');
  const [autoShowAndTell, setAutoShowAndTell] = useState(false);
  const [localCalcKeyId, setLocalCalcKeyId] = useState('');
  const [calcHistory, setCalcHistory] = useState([]);
  const [busyOp, setBusyOp] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Refs for loaded crypto modules, GPU device/accelerators, and strict FHE key isolation
  const symCpuRef = useRef(null);
  const symGpuModRef = useRef(null);
  const fheCpuRef = useRef(null);
  const fheGpuModRef = useRef(null);
  const gpuDeviceRef = useRef(null);
  const gpuAeadEngineRef = useRef(null);
  const gpuFheEngineRef = useRef(null);
  const derivedKeysRef = useRef(null);
  // Device-local FHE keypair for fhe_calc (OS CSPRNG only; secretKey NEVER serialized or derived from #seed=)
  const privateCalcKeysRef = useRef(null);
  const peerRelinKeyCacheRef = useRef(new Map());
  const privateClientJobsRef = useRef(new Map());
  const evaluatedHostJobsRef = useRef(new Set());
  const earlyRevealsRef = useRef(new Map());
  const seenEnvelopeIdsRef = useRef(new Set());
  const bcRef = useRef(null);
  const relaySeqRef = useRef(0);

  // Sync props when acting as embedded mobile twin
  useEffect(() => {
    if (forcedRoom) setRoomId(forcedRoom);
  }, [forcedRoom]);
  useEffect(() => {
    if (forcedMode) setSelectedMode(forcedMode);
  }, [forcedMode]);
  useEffect(() => {
    if (forcedSeedHex) setSeedHex(forcedSeedHex);
  }, [forcedSeedHex]);

  // Discover LAN IPv4 addresses on Desktop for QR code generation
  useEffect(() => {
    if (isMobileRole || embeddedTwin || typeof window === 'undefined') return;
    setSelectedHost(window.location.host);
    fetch('/__numerak_crypto_relay__/lan-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.lanIps) && data.lanIps.length > 0) {
          setLanIps(data.lanIps);
          const port = window.location.port ? `:${window.location.port}` : '';
          if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
            setSelectedHost(`${data.lanIps[0]}${port}`);
          }
        }
      })
      .catch(() => {});
  }, [isMobileRole, embeddedTwin]);

  // Dynamically load ONLY the bare-minimal JS bootstrap needed for the current mode
  const ensureCryptoModules = useCallback(async (modeToLoad, targetBackend) => {
    const needFhe = modeToLoad === 'fhe_chat' || modeToLoad === 'fhe_calc';
    if (!needFhe) {
      if (!symCpuRef.current) {
        symCpuRef.current = await import('../../../../distributions/crypto-minimal.cpu.js');
      }
    } else {
      if (!fheCpuRef.current) {
        fheCpuRef.current = await import('../../../../distributions/fhe-minimal.cpu.js');
        symCpuRef.current = fheCpuRef.current;
      }
    }

    let wgslLoaded = Boolean(symGpuModRef.current || fheGpuModRef.current);
    if (targetBackend === 'webgpu') {
      if (!gpuDeviceRef.current) {
        if (typeof navigator === 'undefined' || !navigator.gpu) {
          throw new Error('WebGPU navigator.gpu is not available on this browser or mobile device');
        }
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) {
          throw new Error('No WebGPU hardware adapter available on this testing device');
        }
        gpuDeviceRef.current = await adapter.requestDevice();
      }
      if (!needFhe) {
        if (!symGpuModRef.current) {
          symGpuModRef.current = await import('../../../../distributions/crypto-minimal.webgpu.js');
        }
        if (!gpuAeadEngineRef.current) {
          gpuAeadEngineRef.current = new symGpuModRef.current.GoldenAeadWebGPU(gpuDeviceRef.current);
        }
      } else {
        if (!fheGpuModRef.current) {
          fheGpuModRef.current = await import('../../../../distributions/fhe-minimal.webgpu.js');
        }
        if (!gpuFheEngineRef.current) {
          gpuFheEngineRef.current = new fheGpuModRef.current.GoldenFHEMinimalWebGPU(gpuDeviceRef.current);
        }
      }
      wgslLoaded = true;
      setGpuAvailable(true);
    }

    // Derive room transport/receipt MAC keys (and shared RLWE chat key ONLY for fhe_chat)
    const baseMod = needFhe ? fheCpuRef.current : symCpuRef.current;
    const seedBytes = hexToBytes(seedHex.padEnd(64, '0').slice(0, 64));
    const roomBytes = new TextEncoder().encode(roomId);
    const needChatFhe = modeToLoad === 'fhe_chat';
    const cacheTag = `${roomId}:${seedHex}:${needChatFhe ? 'fhe_chat' : 'base'}`;
    if (!derivedKeysRef.current || derivedKeysRef.current.cacheTag !== cacheTag) {
      const symKey32 = baseMod.goldenSpongeKDF(seedBytes, roomBytes, 'numerak-viz-sym-aead-v1', 32);
      const roomReceiptKey32 = baseMod.goldenSpongeKDF(seedBytes, roomBytes, 'numerak-viz-blind-host-receipt-v1', 32);
      let chatFheKeys = derivedKeysRef.current ? derivedKeysRef.current.chatFheKeys : null;
      if (needChatFhe && (!chatFheKeys || derivedKeysRef.current?.roomSeedTag !== `${roomId}:${seedHex}`)) {
        const fheSeed32 = baseMod.goldenSpongeKDF(seedBytes, roomBytes, 'numerak-viz-min-fhe-v1', 32);
        chatFheKeys = fheCpuRef.current.minFheKeygen({ seed32: fheSeed32 });
      }
      derivedKeysRef.current = {
        cacheTag,
        roomSeedTag: `${roomId}:${seedHex}`,
        symKey32,
        roomReceiptKey32,
        chatFheKeys
      };
    }

    // For fhe_calc, generate a strictly device-local OS-random FHE keypair (never derived from #seed=)
    if (modeToLoad === 'fhe_calc' && !privateCalcKeysRef.current) {
      const kp = fheCpuRef.current.minFheKeygen();
      const keyId = fheCpuRef.current.minFhePublicKeyFingerprint(kp.publicKey);
      const relinKeyWire = fheCpuRef.current.minFheSerializeRelinKey(kp.relinKey);
      privateCalcKeysRef.current = {
        secretKey: kp.secretKey,
        publicKey: kp.publicKey,
        relinKey: kp.relinKey,
        relinKeyWire,
        keyId
      };
      setLocalCalcKeyId(keyId);
    }

    setBootstrapInfo({
      tier: needFhe
        ? (targetBackend === 'webgpu' ? 'fhe-minimal (JS + WebGPU, 78.1 KB)' : 'fhe-minimal/js (Pure JS, 61.9 KB, 0 WGSL)')
        : (targetBackend === 'webgpu' ? 'crypto-minimal (JS + WebGPU, 59.0 KB)' : 'crypto-minimal/js (Pure JS, 29.1 KB, 0 WGSL)'),
      wgslLoaded
    });
  }, [roomId, seedHex]);

  // Transmit an envelope across BroadcastChannel and the LAN HTTP blind relay
  const broadcastToTransport = useCallback(async (env) => {
    if (bcRef.current) {
      try {
        bcRef.current.postMessage(env);
      } catch {}
    }
    try {
      await fetch(`/__numerak_crypto_relay__/room/${encodeURIComponent(roomId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(env)
      });
    } catch {}
  }, [roomId]);

  // Handle incoming encrypted envelope (from BroadcastChannel or LAN blind relay)
  const handleIncomingEnvelope = useCallback(async (env) => {
    if (!env || !env.id || seenEnvelopeIdsRef.current.has(env.id)) return;
    seenEnvelopeIdsRef.current.add(env.id);

    if (env.kind === 'mode_sync' && env.mode && ['symmetric_chat', 'fhe_chat', 'fhe_calc'].includes(env.mode)) {
      setSelectedMode(env.mode);
      return;
    }

    if (env.kind === 'fhe_host_ready') {
      if (env.senderRole !== role && bcRef.current) {
        for (const job of privateClientJobsRef.current.values()) {
          if (!job.completed && job.reqEnvelope) {
            try {
              bcRef.current.postMessage(job.reqEnvelope);
            } catch {}
          }
        }
      }
      return;
    }

    try {
      await ensureCryptoModules(env.mode || selectedMode, backend);
      const keys = derivedKeysRef.current;
      const t0 = performance.now();

      if (env.kind === 'sym_chat') {
        const symMod = symCpuRef.current;
        const nonce12 = b64ToBytes(env.nonceB64);
        const ctBytes = b64ToBytes(env.ctB64);
        const tag28 = b64ToBytes(env.tagB64);
        const aad = new TextEncoder().encode(`${roomId}:${env.senderRole}`);

        let ptBytes;
        let decBackend = 'JS';
        if (backend === 'webgpu' && gpuAeadEngineRef.current) {
          ptBytes = await gpuAeadEngineRef.current.aeadDecryptGPU(keys.symKey32, nonce12, ctBytes, tag28, aad);
          decBackend = 'WebGPU';
        } else {
          ptBytes = symMod.goldenAeadDecrypt(keys.symKey32, nonce12, ctBytes, tag28, aad);
        }
        const decMs = performance.now() - t0;
        const text = new TextDecoder().decode(ptBytes);
        setMessages((prev) => [
          ...prev,
          {
            id: env.id,
            senderRole: env.senderRole,
            senderBackend: env.senderBackend,
            decBackend,
            mode: 'symmetric_chat',
            text,
            encMs: env.encMs,
            decMs,
            wireSummary: `ARX-512 ct=${bytesToHex(ctBytes, 14)} (${ctBytes.length}B) | L_313 MAC=${bytesToHex(tag28, 10)} (VERIFIED)`
          }
        ]);
        return;
      }

      if (env.kind === 'fhe_chat') {
        const fheMod = fheCpuRef.current;
        const ct = fheMod.minFheDeserializeCiphertext(env.ctWire);
        const dec = fheMod.minFheDecryptText(keys.chatFheKeys.secretKey, ct);
        let unshiftedText = null;
        if (env.relayShift) {
          const restoredCt = fheMod.minFheHomomorphicShiftText(ct, -env.relayShift, dec.byteLength);
          unshiftedText = fheMod.minFheDecryptText(keys.chatFheKeys.secretKey, restoredCt).text;
        }
        const decMs = performance.now() - t0;
        setMessages((prev) => [
          ...prev,
          {
            id: env.id,
            senderRole: env.senderRole,
            senderBackend: env.senderBackend,
            decBackend: 'JS RLWE',
            mode: 'fhe_chat',
            text: unshiftedText ? `${unshiftedText}  [in-transit relay shifted: "${dec.text}"]` : dec.text,
            encMs: env.encMs,
            decMs,
            wireSummary: `RLWE R_Q (N=256, Q~2^60) wire=${env.ctWire.slice(0, 24)}... (4.1 KB) | noise budget=${dec.noiseBudgetBits} bits`
          }
        ]);
        return;
      }

      // Blind Compute Host path: evaluate peer's ciphertexts WITHOUT any secretKey
      if (env.kind === 'fhe_calc_request') {
        if (env.clientRole === role || evaluatedHostJobsRef.current.has(env.jobId)) return;
        evaluatedHostJobsRef.current.add(env.jobId);

        const fheMod = fheCpuRef.current;
        const inCts = (env.inputWires || []).map((w) => fheMod.minFheDeserializeCiphertext(w));
        let peerRelinKey = env.clientKeyId ? peerRelinKeyCacheRef.current.get(env.clientKeyId) : null;
        if (!peerRelinKey && env.relinKeyWire) {
          peerRelinKey = fheMod.minFheDeserializeRelinKey(env.relinKeyWire);
          if (env.clientKeyId) peerRelinKeyCacheRef.current.set(env.clientKeyId, peerRelinKey);
        }

        const useGpu = backend === 'webgpu' && gpuFheEngineRef.current;
        const tEval0 = performance.now();
        let outCt;
        if (env.op === 'add') {
          outCt = useGpu ? await gpuFheEngineRef.current.addGPU(inCts[0], inCts[1]) : fheMod.minFheAdd(inCts[0], inCts[1]);
        } else if (env.op === 'sub') {
          outCt = useGpu ? await gpuFheEngineRef.current.subGPU(inCts[0], inCts[1]) : fheMod.minFheSub(inCts[0], inCts[1]);
        } else if (env.op === 'mul') {
          outCt = useGpu
            ? await gpuFheEngineRef.current.mulGPU(inCts[0], inCts[1], peerRelinKey)
            : fheMod.minFheMul(inCts[0], inCts[1], peerRelinKey);
        } else if (env.op === 'square') {
          outCt = useGpu
            ? await gpuFheEngineRef.current.squareGPU(inCts[0], peerRelinKey)
            : fheMod.minFheSquare(inCts[0], peerRelinKey);
        } else {
          const coeffs = Array.isArray(env.polyCoeffs) ? env.polyCoeffs : [0, 0, 0];
          outCt = useGpu
            ? await gpuFheEngineRef.current.evalPoly2GPU(inCts[0], coeffs, peerRelinKey)
            : fheMod.minFheEvalPoly2(inCts[0], coeffs, peerRelinKey);
        }
        const evalMs = performance.now() - tEval0;

        const outWire = fheMod.minFheSerializeCiphertext(outCt);
        const receipt = fheMod.minFheCreateReceipt(keys.roomReceiptKey32, env.circuitSpec, env.inputWires, outWire);
        const hostBackendLabel = useGpu ? 'WebGPU (5-Prime L1-SRAM NTT)' : 'Pure-JS (CPU NTT)';
        const earlyReveal = earlyRevealsRef.current.get(env.jobId) || null;

        setCalcHistory((prev) => [
          {
            id: `host-${env.jobId}`,
            jobId: env.jobId,
            viewKind: 'blind_host',
            clientRole: env.clientRole,
            clientKeyId: env.clientKeyId || 'ephemeral',
            hostRole: role,
            evalBackend: hostBackendLabel,
            circuitLabel: env.circuitLabel,
            evalMs,
            ctPreview: `in0.a0[0]=${inCts[0].a[0][0]} -> out.a0[0..2]=[${outCt.a[0][0]}, ${outCt.a[0][1]}, ${outCt.a[0][2]}] | depth=${outCt.mulDepth}`,
            revealedEcho: earlyReveal
          },
          ...prev
        ]);

        const resEnv = {
          id: `res-${env.jobId}-${role}`,
          kind: 'fhe_calc_response',
          mode: 'fhe_calc',
          jobId: env.jobId,
          clientRole: env.clientRole,
          hostRole: role,
          hostBackend: hostBackendLabel,
          circuitSpec: env.circuitSpec,
          outWire,
          receipt,
          evalMs
        };
        seenEnvelopeIdsRef.current.add(resEnv.id);
        await broadcastToTransport(resEnv);
        return;
      }

      // Key-Owner Client path: verify Blind Host's receipt and decrypt privately with local secretKey
      if (env.kind === 'fhe_calc_response') {
        const localJob = privateClientJobsRef.current.get(env.jobId);
        if (!localJob || localJob.completed) return;
        localJob.completed = true;

        const fheMod = fheCpuRef.current;
        const receiptOk = Boolean(
          env.receipt &&
          env.receipt.opName === localJob.circuitSpec &&
          fheMod.minFheVerifyReceipt(keys.roomReceiptKey32, env.receipt, localJob.inputWires, env.outWire)
        );
        const outCt = fheMod.minFheDeserializeCiphertext(env.outWire);
        const tDec0 = performance.now();
        const dec = fheMod.minFheDecryptScalar(localJob.secretKey, outCt);
        const decMs = performance.now() - tDec0;

        setCalcHistory((prev) =>
          prev.map((item) =>
            item.jobId === env.jobId && item.viewKind === 'client'
              ? {
                  ...item,
                  status: 'decrypted',
                  hostRole: env.hostRole,
                  evalBackend: env.hostBackend,
                  evalMs: env.evalMs,
                  decMs,
                  decryptedVal: dec.value,
                  noiseBudgetBits: dec.noiseBudgetBits,
                  receiptOk,
                  revealedToHost: Boolean(localJob.autoReveal),
                  ctPreview: `out.a0[0..2]=[${outCt.a[0][0]}, ${outCt.a[0][1]}, ${outCt.a[0][2]}] | depth=${outCt.mulDepth}`
                }
              : item
          )
        );

        if (localJob.autoReveal) {
          const revEnv = {
            id: `rev-${env.jobId}-${Date.now()}`,
            kind: 'fhe_calc_reveal',
            mode: 'fhe_calc',
            jobId: env.jobId,
            revealedBy: role,
            decryptedVal: dec.value,
            exprSummary: localJob.exprLabel
          };
          seenEnvelopeIdsRef.current.add(revEnv.id);
          await broadcastToTransport(revEnv);
        }
        return;
      }

      // Optional Show & Tell path: Client voluntarily echoes decrypted plaintext back to Blind Host
      if (env.kind === 'fhe_calc_reveal') {
        const echoPayload = {
          revealedBy: env.revealedBy,
          decryptedVal: env.decryptedVal,
          exprSummary: env.exprSummary
        };
        earlyRevealsRef.current.set(env.jobId, echoPayload);
        setCalcHistory((prev) =>
          prev.map((item) => {
            if (item.jobId !== env.jobId) return item;
            if (item.viewKind === 'blind_host') {
              return { ...item, revealedEcho: echoPayload };
            }
            if (item.viewKind === 'client') {
              return { ...item, revealedToHost: true };
            }
            return item;
          })
        );
      }
    } catch (err) {
      setErrorMsg(`Envelope processing failed: ${err.message}`);
    }
  }, [backend, broadcastToTransport, ensureCryptoModules, role, roomId, selectedMode]);

  // Publish envelope locally + across BroadcastChannel and LAN HTTP blind relay
  const publishEnvelope = useCallback(async (env) => {
    await handleIncomingEnvelope(env);
    await broadcastToTransport(env);
  }, [broadcastToTransport, handleIncomingEnvelope]);

  // Connect room BroadcastChannel & LAN HTTP polling when started
  useEffect(() => {
    if (!started) return;
    let cancelled = false;
    ensureCryptoModules(selectedMode, backend).catch((err) => {
      setErrorMsg(err.message);
    });

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(`numerak-crypto-room-${roomId}`);
      bc.onmessage = (ev) => {
        if (!cancelled && ev.data) handleIncomingEnvelope(ev.data);
      };
      bcRef.current = bc;
      if (selectedMode === 'fhe_calc') {
        try {
          bc.postMessage({
            id: `ready-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'fhe_host_ready',
            mode: 'fhe_calc',
            senderRole: role
          });
        } catch {}
      }
    }

    const pollRoomOnce = async () => {
      try {
        const resp = await fetch(`/__numerak_crypto_relay__/room/${encodeURIComponent(roomId)}?after=${relaySeqRef.current}`);
        if (!resp.ok) return;
        const data = await resp.json();
        if (cancelled || !data || !Array.isArray(data.items)) return;
        for (const item of data.items) {
          if (item.seq > relaySeqRef.current) relaySeqRef.current = item.seq;
          await handleIncomingEnvelope(item.envelope);
        }
      } catch {}
    };

    pollRoomOnce();
    const pollTimer = setInterval(pollRoomOnce, 900);

    return () => {
      cancelled = true;
      clearInterval(pollTimer);
      if (bcRef.current) {
        bcRef.current.close();
        bcRef.current = null;
      }
    };
  }, [started, roomId, selectedMode, backend, role, ensureCryptoModules, handleIncomingEnvelope]);

  // Switch compute backend (Pure JS <-> WebGPU)
  const handleSwitchBackend = async (nextBackend) => {
    setErrorMsg('');
    if (nextBackend === 'js') {
      setBackend('js');
      setGpuStatusMsg('Switched to Pure-JS Engine (deterministic 0-ULP CPU execution).');
      if (started) await ensureCryptoModules(selectedMode, 'js');
      return;
    }
    try {
      await ensureCryptoModules(selectedMode, 'webgpu');
      setBackend('webgpu');
      setGpuStatusMsg('WebGPU compute pipeline active (0-ULP bit-exact parity with Pure JS).');
    } catch (err) {
      setBackend('js');
      setGpuAvailable(false);
      setGpuStatusMsg(
        isMobileRole
          ? `Mobile WebGPU unavailable (${err.message}). Continuing smoothly on Pure-JS Bootstrap.`
          : `WebGPU unavailable (${err.message}). Running on Pure-JS fallback.`
      );
    }
  };

  const handleStartSession = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await ensureCryptoModules(selectedMode, backend);
      setStarted(true);
      await publishEnvelope({
        id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: 'mode_sync',
        mode: selectedMode,
        senderRole: role
      });
    } catch (err) {
      setBackend('js');
      await ensureCryptoModules(selectedMode, 'js');
      setStarted(true);
      setGpuStatusMsg(`WebGPU unavailable (${err.message}); started on Pure-JS Bootstrap.`);
    }
  };

  const handleSendChat = async (e) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    setBusyOp(true);
    setErrorMsg('');
    try {
      await ensureCryptoModules(selectedMode, backend);
      const keys = derivedKeysRef.current;
      const msgId = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      if (selectedMode === 'symmetric_chat') {
        const symMod = symCpuRef.current;
        const nonce12 = symMod.goldenRandomBytes(12);
        const ptBytes = new TextEncoder().encode(trimmed);
        const aad = new TextEncoder().encode(`${roomId}:${role}`);
        const t0 = performance.now();
        let encRes;
        let usedBackend = 'JS';
        if (backend === 'webgpu' && gpuAeadEngineRef.current) {
          encRes = await gpuAeadEngineRef.current.aeadEncryptGPU(keys.symKey32, nonce12, ptBytes, aad);
          usedBackend = 'WebGPU';
        } else {
          encRes = symMod.goldenAeadEncrypt(keys.symKey32, nonce12, ptBytes, aad);
        }
        const encMs = performance.now() - t0;
        setChatInput('');
        await publishEnvelope({
          id: msgId,
          kind: 'sym_chat',
          mode: 'symmetric_chat',
          senderRole: role,
          senderBackend: usedBackend,
          nonceB64: bytesToB64(nonce12),
          ctB64: bytesToB64(encRes.ciphertext),
          tagB64: bytesToB64(encRes.tag),
          encMs
        });
      } else if (selectedMode === 'fhe_chat') {
        const fheMod = fheCpuRef.current;
        const t0 = performance.now();
        let ct = fheMod.minFheEncryptText(keys.chatFheKeys.publicKey, trimmed);
        if (relayShiftDelta !== 0) {
          ct = fheMod.minFheHomomorphicShiftText(ct, relayShiftDelta, trimmed.length);
        }
        const ctWire = fheMod.minFheSerializeCiphertext(ct);
        const encMs = performance.now() - t0;
        setChatInput('');
        await publishEnvelope({
          id: msgId,
          kind: 'fhe_chat',
          mode: 'fhe_chat',
          senderRole: role,
          senderBackend: backend === 'webgpu' ? 'WebGPU+RLWE' : 'Pure-JS RLWE',
          ctWire,
          relayShift: relayShiftDelta,
          encMs
        });
      }
    } catch (err) {
      setErrorMsg(`Send failed: ${err.message}`);
    } finally {
      setBusyOp(false);
    }
  };

  const handleRotatePrivateFheKey = async () => {
    setErrorMsg('');
    try {
      await ensureCryptoModules('fhe_calc', backend);
      const fheMod = fheCpuRef.current;
      const kp = fheMod.minFheKeygen();
      const keyId = fheMod.minFhePublicKeyFingerprint(kp.publicKey);
      const relinKeyWire = fheMod.minFheSerializeRelinKey(kp.relinKey);
      privateCalcKeysRef.current = {
        secretKey: kp.secretKey,
        publicKey: kp.publicKey,
        relinKey: kp.relinKey,
        relinKeyWire,
        keyId
      };
      setLocalCalcKeyId(keyId);
    } catch (err) {
      setErrorMsg(`Private FHE key rotation failed: ${err.message}`);
    }
  };

  const handleRevealToHost = async (item) => {
    if (!item || item.viewKind !== 'client' || item.status !== 'decrypted' || item.revealedToHost) return;
    const revEnv = {
      id: `rev-${item.jobId}-${Date.now()}`,
      kind: 'fhe_calc_reveal',
      mode: 'fhe_calc',
      jobId: item.jobId,
      revealedBy: role,
      decryptedVal: item.decryptedVal,
      exprSummary: item.exprLabel
    };
    await publishEnvelope(revEnv);
  };

  const handleRunFheCalc = async (e) => {
    e.preventDefault();
    const isUnary = calcOp === 'square' || calcOp === 'poly2';
    const xNum = Number(calcX);
    const yNum = isUnary ? 0 : Number(calcY);
    if (!Number.isFinite(xNum) || !Number.isFinite(yNum) || Math.abs(xNum) > 180 || Math.abs(yNum) > 180) {
      setErrorMsg('Enter finite integers in [-180, 180] so depth-1 products remain exact modulo T = 65537.');
      return;
    }
    const xInt = Math.round(xNum);
    const yInt = Math.round(yNum);
    const c2Int = Math.round(Number(polyC2) || 0);
    const c1Int = Math.round(Number(polyC1) || 0);
    const c0Int = Math.round(Number(polyC0) || 0);

    setBusyOp(true);
    setErrorMsg('');
    try {
      await ensureCryptoModules('fhe_calc', backend);
      const fheMod = fheCpuRef.current;
      const localKeys = privateCalcKeysRef.current;

      const tEnc0 = performance.now();
      const ctX = fheMod.minFheEncryptScalar(localKeys.publicKey, xInt, { scale: 1 });
      const inputCts = isUnary ? [ctX] : [ctX, fheMod.minFheEncryptScalar(localKeys.publicKey, yInt, { scale: 1 })];
      const inputWires = inputCts.map((c) => fheMod.minFheSerializeCiphertext(c));
      const encMs = performance.now() - tEnc0;

      let exprLabel;
      let expectedOracle;
      let circuitLabel;
      let circuitSpec;
      let needsRelin = false;
      let polyCoeffs = null;

      if (calcOp === 'add') {
        exprLabel = `Enc(${xInt}) + Enc(${yInt})`;
        expectedOracle = xInt + yInt;
        circuitLabel = 'Enc(x) + Enc(y)';
        circuitSpec = 'BFV_R_Q:add(ct0,ct1)';
      } else if (calcOp === 'sub') {
        exprLabel = `Enc(${xInt}) - Enc(${yInt})`;
        expectedOracle = xInt - yInt;
        circuitLabel = 'Enc(x) - Enc(y)';
        circuitSpec = 'BFV_R_Q:sub(ct0,ct1)';
      } else if (calcOp === 'mul') {
        exprLabel = `Enc(${xInt}) * Enc(${yInt})`;
        expectedOracle = xInt * yInt;
        circuitLabel = 'Enc(x) * Enc(y)';
        circuitSpec = 'BFV_R_Q:mul_relin(ct0,ct1)';
        needsRelin = true;
      } else if (calcOp === 'square') {
        exprLabel = `Enc(${xInt})^2`;
        expectedOracle = xInt * xInt;
        circuitLabel = 'Enc(x)^2';
        circuitSpec = 'BFV_R_Q:square_relin(ct0)';
        needsRelin = true;
      } else {
        polyCoeffs = [c0Int, c1Int, c2Int];
        exprLabel = `${c2Int}*Enc(${xInt})^2 + (${c1Int})*Enc(${xInt}) + (${c0Int})`;
        expectedOracle = c2Int * xInt * xInt + c1Int * xInt + c0Int;
        circuitLabel = `${c2Int}*Enc(x)^2 + (${c1Int})*Enc(x) + (${c0Int})`;
        circuitSpec = `BFV_R_Q:poly2_relin(ct0;c2=${c2Int},c1=${c1Int},c0=${c0Int})`;
        needsRelin = true;
      }

      const jobId = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const reqEnv = {
        id: `req-${jobId}`,
        kind: 'fhe_calc_request',
        mode: 'fhe_calc',
        jobId,
        clientRole: role,
        clientKeyId: localKeys.keyId,
        op: calcOp,
        polyCoeffs,
        circuitLabel,
        circuitSpec,
        inputWires,
        relinKeyWire: needsRelin ? localKeys.relinKeyWire : null
      };

      // Store secretKey and plaintext oracle ONLY in this Client's private memory
      privateClientJobsRef.current.set(jobId, {
        secretKey: localKeys.secretKey,
        keyId: localKeys.keyId,
        exprLabel,
        expectedOracle,
        inputWires,
        circuitSpec,
        autoReveal: autoShowAndTell,
        reqEnvelope: reqEnv,
        completed: false
      });

      setCalcHistory((prev) => [
        {
          id: `client-${jobId}`,
          jobId,
          viewKind: 'client',
          status: 'awaiting_host',
          clientRole: role,
          clientKeyId: localKeys.keyId,
          hostRole: null,
          evalBackend: null,
          exprLabel,
          circuitLabel,
          expectedOracle,
          decryptedVal: null,
          noiseBudgetBits: null,
          receiptOk: false,
          encMs,
          evalMs: 0,
          decMs: 0,
          revealedToHost: false,
          ctPreview: `in0.a0[0..2]=[${ctX.a[0][0]}, ${ctX.a[0][1]}, ${ctX.a[0][2]}] | awaiting remote blind host`
        },
        ...prev
      ]);

      seenEnvelopeIdsRef.current.add(reqEnv.id);
      await broadcastToTransport(reqEnv);
    } catch (err) {
      setErrorMsg(`Encrypted delegation failed: ${err.message}`);
    } finally {
      setBusyOp(false);
    }
  };

  // Build mobile pure-JS bootstrap URL (key seed placed in #hash fragment so it never leaks in HTTP GET logs)
  const mobileBootstrapUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const proto = window.location.protocol;
    const host = selectedHost || window.location.host;
    const basePath = window.location.pathname;
    const qs = new URLSearchParams({
      role: 'mobile',
      room: roomId,
      mode: selectedMode,
      autostart: '1'
    }).toString();
    return `${proto}//${host}${basePath}?${qs}#seed=${seedHex}`;
  }, [selectedHost, roomId, selectedMode, seedHex]);

  const qrSvg = useMemo(() => {
    if (!mobileBootstrapUrl || isMobileRole) return null;
    try {
      const mat = generateQrMatrix(mobileBootstrapUrl);
      return buildQrSvgPath(mat, 3);
    } catch {
      return null;
    }
  }, [mobileBootstrapUrl, isMobileRole]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(mobileBootstrapUrl);
      setCopyFeedback('Copied mobile Pure-JS bootstrap URL');
      setTimeout(() => setCopyFeedback(''), 2200);
    } catch {
      setCopyFeedback('Select and copy the URL below');
    }
  };

  const mainContent = (
    <div className={embeddedTwin ? 'cf-shell cf-shell-embedded' : 'cf-shell'}>
      <header className="cf-topbar">
        <div>
          <h1 className="cf-heading" id={`${uidPrefix}-heading`}>
            {isMobileRole
              ? 'Numerak Mobile Pure-JS Crypto & FHE Bootstrap'
              : 'Numerak Pure-Golden Crypto & FHE Studio'}
          </h1>
          <p className="cf-subheading">
            {isMobileRole
              ? `Room ${roomId} — Zero-WGSL Sponge-Whitened Golden CSPRNG, Lucas-L313 AEAD & 60-Bit Proth RLWE`
              : 'Desktop JS / WebGPU Switchable Host + QR Handoff to Mobile Pure-JS Bootstrap'}
          </p>
        </div>
        <div className="cf-pill-row">
          <span className="cf-pill cf-pill-gold">
            Role: {isMobileRole ? 'Mobile Pure-JS Client' : 'Desktop Host'}
          </span>
          <span className={`cf-pill ${backend === 'webgpu' ? 'cf-pill-gpu' : 'cf-pill-js'}`}>
            Backend: {backend === 'webgpu' ? 'WebGPU Compute' : 'Pure JS (CPU)'}
          </span>
          <span className="cf-pill">
            Bundle: {bootstrapInfo.tier}
          </span>
        </div>
      </header>

      <div className="cf-grid">
        {/* Left Column: Mode Configuration, Engine Switcher & Desktop QR Mobile Bootstrap */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <form className="cf-card" onSubmit={handleStartSession} aria-labelledby={`${uidPrefix}-setup-title`}>
            <h2 className="cf-card-title" id={`${uidPrefix}-setup-title`}>
              1. Mode &amp; Execution Backend
            </h2>

            <fieldset className="cf-fieldset">
              <legend className="cf-legend">Application Mode</legend>

              <div className="cf-radio-item">
                <input
                  type="radio"
                  id={`${uidPrefix}-mode-sym`}
                  name={`${uidPrefix}-mode`}
                  value="symmetric_chat"
                  checked={selectedMode === 'symmetric_chat'}
                  onChange={() => setSelectedMode('symmetric_chat')}
                />
                <label htmlFor={`${uidPrefix}-mode-sym`} className="cf-radio-label">
                  <span>Symmetric Encrypted Chat</span>
                  <span className="cf-radio-desc">
                    Golden-ARX-512 stream + 218-bit Lucas-Prime F_L313 MAC (29.1 KB mobile JS)
                  </span>
                </label>
              </div>

              <div className="cf-radio-item">
                <input
                  type="radio"
                  id={`${uidPrefix}-mode-fhe-chat`}
                  name={`${uidPrefix}-mode`}
                  value="fhe_chat"
                  checked={selectedMode === 'fhe_chat'}
                  onChange={() => setSelectedMode('fhe_chat')}
                />
                <label htmlFor={`${uidPrefix}-mode-fhe-chat`} className="cf-radio-label">
                  <span>FHE Bidirectional Chat</span>
                  <span className="cf-radio-desc">
                    60-bit Proth RLWE lattice ciphertexts + homomorphic in-transit byte transforms
                  </span>
                </label>
              </div>

              <div className="cf-radio-item">
                <input
                  type="radio"
                  id={`${uidPrefix}-mode-fhe-calc`}
                  name={`${uidPrefix}-mode`}
                  value="fhe_calc"
                  checked={selectedMode === 'fhe_calc'}
                  onChange={() => setSelectedMode('fhe_calc')}
                />
                <label htmlFor={`${uidPrefix}-mode-fhe-calc`} className="cf-radio-label">
                  <span>FHE Encrypted Calculator</span>
                  <span className="cf-radio-desc">
                    Homomorphic +, -, *, x^2, and quadratic c2*x^2 + c1*x + c0 with Lucas-L313 receipts
                  </span>
                </label>
              </div>
            </fieldset>

            <fieldset className="cf-fieldset">
              <legend className="cf-legend">Compute Engine (Live Switchable)</legend>
              {!isMobileRole ? (
                <div className="cf-radio-row-inline">
                  <div className="cf-radio-item">
                    <input
                      type="radio"
                      id={`${uidPrefix}-be-js`}
                      name={`${uidPrefix}-backend`}
                      value="js"
                      checked={backend === 'js'}
                      onChange={() => handleSwitchBackend('js')}
                    />
                    <label htmlFor={`${uidPrefix}-be-js`} className="cf-radio-label">
                      <span>Pure JS</span>
                      <span className="cf-radio-desc">0-ULP CPU reference</span>
                    </label>
                  </div>
                  <div className="cf-radio-item">
                    <input
                      type="radio"
                      id={`${uidPrefix}-be-gpu`}
                      name={`${uidPrefix}-backend`}
                      value="webgpu"
                      checked={backend === 'webgpu'}
                      onChange={() => handleSwitchBackend('webgpu')}
                    />
                    <label htmlFor={`${uidPrefix}-be-gpu`} className="cf-radio-label">
                      <span>WebGPU</span>
                      <span className="cf-radio-desc">L1-SRAM WGSL</span>
                    </label>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="cf-btn-row">
                    <button
                      type="button"
                      className="cf-btn"
                      onClick={() => handleSwitchBackend('js')}
                      disabled={backend === 'js'}
                    >
                      Use Pure-JS Bootstrap
                    </button>
                    <button
                      type="button"
                      className="cf-btn"
                      onClick={() => handleSwitchBackend('webgpu')}
                    >
                      Probe Mobile WebGPU (Experimental)
                    </button>
                  </div>
                </div>
              )}
              <div className={`cf-alert ${isMobileRole && !gpuAvailable ? 'cf-alert-warn' : ''}`} aria-live="polite">
                {gpuStatusMsg}
              </div>
            </fieldset>

            <div className="cf-field">
              <label htmlFor={`${uidPrefix}-room`} className="cf-label">Session Room ID</label>
              <input
                id={`${uidPrefix}-room`}
                name="room"
                type="text"
                className="cf-input cf-mono-input"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value.replace(/[^A-Za-z0-9_-]/g, ''))}
                autocorrect="off"
                autocapitalize="none"
                spellCheck={false}
                required
              />
            </div>

            <div className="cf-btn-row">
              <button type="submit" className="cf-btn cf-btn-primary">
                {started ? 'Sync Mode & Re-Announce Room' : 'Start Encrypted Session'}
              </button>
              {!isMobileRole && !embeddedTwin && (
                <button
                  type="button"
                  className="cf-btn cf-btn-emerald"
                  onClick={() => {
                    setStarted(true);
                    setShowTwin((v) => !v);
                  }}
                >
                  {showTwin ? 'Hide Inline Mobile Twin' : 'Spawn Inline Mobile Pure-JS Twin'}
                </button>
              )}
            </div>
          </form>

          {/* Desktop-Only QR Code & Mobile Pure-JS Bootstrap Link Card */}
          {!isMobileRole && !embeddedTwin && (
            <section className="cf-card" aria-labelledby={`${uidPrefix}-qr-title`}>
              <h2 className="cf-card-title" id={`${uidPrefix}-qr-title`}>
                2. Mobile Pure-JS Bootstrap (QR &amp; Link)
              </h2>

              <div className="cf-qr-wrap">
                <div className="cf-qr-box">
                  {qrSvg ? (
                    <svg
                      viewBox={`0 0 ${qrSvg.viewSize} ${qrSvg.viewSize}`}
                      className="cf-qr-svg"
                      role="img"
                      aria-label="QR Code for Mobile Pure-JS Bootstrap URL"
                    >
                      <rect width={qrSvg.viewSize} height={qrSvg.viewSize} fill="#ffffff" />
                      <path d={qrSvg.pathData} fill="#0b0f17" />
                    </svg>
                  ) : (
                    <span style={{ color: '#0b0f17', fontSize: '0.75rem' }}>QR Ready</span>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <span className="cf-hint">
                    Scan on a phone to boot the zero-WGSL Pure-JS client. Key material stays inside the
                    <code> #seed= </code> fragment and never touches HTTP server logs.
                  </span>
                  {lanIps.length > 0 && (
                    <div className="cf-field">
                      <label htmlFor={`${uidPrefix}-host-sel`} className="cf-label">QR Host Address</label>
                      <select
                        id={`${uidPrefix}-host-sel`}
                        className="cf-select cf-mono-input"
                        value={selectedHost}
                        onChange={(e) => setSelectedHost(e.target.value)}
                      >
                        {lanIps.map((ip) => {
                          const port = window.location.port ? `:${window.location.port}` : '';
                          const h = `${ip}${port}`;
                          return <option key={h} value={h}>{h} (Wi-Fi LAN)</option>;
                        })}
                        <option value={window.location.host}>{window.location.host} (Local)</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <div className="cf-field">
                <label htmlFor={`${uidPrefix}-mob-url`} className="cf-label">Mobile Pure-JS Bootstrap URL</label>
                <input
                  id={`${uidPrefix}-mob-url`}
                  name="mobileUrl"
                  type="text"
                  readOnly
                  className="cf-input cf-mono-input"
                  value={mobileBootstrapUrl}
                  autocorrect="off"
                  autocapitalize="none"
                  spellCheck={false}
                />
              </div>

              <div className="cf-btn-row">
                <button type="button" className="cf-btn" onClick={handleCopyLink}>
                  Copy Mobile Link
                </button>
                <a
                  href={mobileBootstrapUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="cf-btn"
                  style={{ textDecoration: 'none' }}
                >
                  Open Mobile Pure-JS Tab &rarr;
                </a>
                <button
                  type="button"
                  className="cf-btn"
                  onClick={() => setSeedHex(randomSeedHex32())}
                >
                  Rotate Session Key
                </button>
              </div>
              {copyFeedback && (
                <div className="cf-hint" aria-live="polite" style={{ color: '#7ee787' }}>
                  {copyFeedback}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right Column: Active Workspace (Symmetric Chat | FHE Bidirectional Chat | FHE Calculator) */}
        <section className="cf-card" aria-labelledby={`${uidPrefix}-work-title`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <h2 className="cf-card-title" id={`${uidPrefix}-work-title`}>
              {selectedMode === 'symmetric_chat' && 'Symmetric Encrypted Chat (Golden-ARX-512 + Lucas-L313 AEAD)'}
              {selectedMode === 'fhe_chat' && 'FHE Bidirectional Lattice Chat (60-Bit Proth R_Q, N = 256)'}
              {selectedMode === 'fhe_calc' && 'FHE Encrypted Calculator (Homomorphic Ring R_Q + Lucas-L313 Receipts)'}
            </h2>
            <span className="cf-hint">
              {started ? `Connected to room "${roomId}"` : 'Select a mode and click "Start Encrypted Session"'}
            </span>
          </div>

          {errorMsg && (
            <div className="cf-alert cf-alert-warn" role="alert">
              {errorMsg}
            </div>
          )}

          {!started ? (
            <div className="cf-alert">
              Session is idle. Pick your mode on the left ({isMobileRole ? 'Pure-JS Mobile Bootstrap' : 'JS or WebGPU'})
              and press <strong>Start Encrypted Session</strong>.
            </div>
          ) : selectedMode === 'fhe_calc' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="cf-key-isolation-bar">
                <div>
                  <strong>Strict FHE Key Isolation:</strong>{' '}
                  Local PK <code>#{localCalcKeyId ? localCalcKeyId.slice(0, 12) : 'initializing'}</code>{' '}
                  <span className="cf-hint">
                    (OS-random <code>secretKey</code> stays strictly in this device&apos;s RAM — never derived from <code>#seed=</code> or sent over the wire)
                  </span>
                </div>
                <button type="button" className="cf-btn" onClick={handleRotatePrivateFheKey}>
                  Rotate Private FHE Key
                </button>
              </div>

              <form onSubmit={handleRunFheCalc} aria-labelledby={`${uidPrefix}-work-title`} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div className="cf-calc-grid">
                  <div className="cf-field">
                    <label htmlFor={`${uidPrefix}-calc-x`} className="cf-label">Private Plaintext Operand x (-180..180)</label>
                    <input
                      id={`${uidPrefix}-calc-x`}
                      name="calcX"
                      type="text"
                      inputMode="numeric"
                      pattern="-?[0-9]+"
                      className="cf-input cf-mono-input"
                      value={calcX}
                      onChange={(e) => setCalcX(e.target.value)}
                      required
                    />
                  </div>
                  <div className="cf-field">
                    <label htmlFor={`${uidPrefix}-calc-y`} className="cf-label">
                      Private Plaintext Operand y (-180..180){calcOp === 'square' || calcOp === 'poly2' ? ' [unused for unary op]' : ''}
                    </label>
                    <input
                      id={`${uidPrefix}-calc-y`}
                      name="calcY"
                      type="text"
                      inputMode="numeric"
                      pattern="-?[0-9]+"
                      className="cf-input cf-mono-input"
                      value={calcY}
                      onChange={(e) => setCalcY(e.target.value)}
                      disabled={calcOp === 'square' || calcOp === 'poly2'}
                      required={calcOp !== 'square' && calcOp !== 'poly2'}
                    />
                  </div>
                </div>

                <fieldset className="cf-fieldset">
                  <legend className="cf-legend">Homomorphic Circuit Sent to Blind Compute Host</legend>
                  <div className="cf-calc-ops">
                    {[
                      ['add', 'Enc(x) + Enc(y)'],
                      ['sub', 'Enc(x) - Enc(y)'],
                      ['mul', 'Enc(x) * Enc(y) (Depth-1 Relin)'],
                      ['square', 'Enc(x)^2'],
                      ['poly2', 'c2*Enc(x)^2 + c1*Enc(x) + c0']
                    ].map(([opKey, label]) => (
                      <div key={opKey} className="cf-radio-item">
                        <input
                          type="radio"
                          id={`${uidPrefix}-op-${opKey}`}
                          name={`${uidPrefix}-calc-op`}
                          value={opKey}
                          checked={calcOp === opKey}
                          onChange={() => setCalcOp(opKey)}
                        />
                        <label htmlFor={`${uidPrefix}-op-${opKey}`} className="cf-radio-label">
                          <span>{label}</span>
                        </label>
                      </div>
                    ))}
                  </div>
                </fieldset>

                {calcOp === 'poly2' && (
                  <div className="cf-calc-grid">
                    <div className="cf-field">
                      <label htmlFor={`${uidPrefix}-c2`} className="cf-label">Public Circuit Weight c2</label>
                      <input id={`${uidPrefix}-c2`} name="c2" type="text" inputMode="numeric" className="cf-input cf-mono-input" value={polyC2} onChange={(e) => setPolyC2(e.target.value)} />
                    </div>
                    <div className="cf-field">
                      <label htmlFor={`${uidPrefix}-c1`} className="cf-label">Public Circuit Weight c1</label>
                      <input id={`${uidPrefix}-c1`} name="c1" type="text" inputMode="numeric" className="cf-input cf-mono-input" value={polyC1} onChange={(e) => setPolyC1(e.target.value)} />
                    </div>
                    <div className="cf-field">
                      <label htmlFor={`${uidPrefix}-c0`} className="cf-label">Public Circuit Bias c0</label>
                      <input id={`${uidPrefix}-c0`} name="c0" type="text" inputMode="numeric" className="cf-input cf-mono-input" value={polyC0} onChange={(e) => setPolyC0(e.target.value)} />
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor={`${uidPrefix}-auto-reveal`} className="cf-check-row">
                    <input
                      type="checkbox"
                      id={`${uidPrefix}-auto-reveal`}
                      checked={autoShowAndTell}
                      onChange={(e) => setAutoShowAndTell(e.target.checked)}
                    />
                    <span>
                      Show &amp; Tell: Auto-echo decrypted answer back to Blind Host after private decryption
                    </span>
                  </label>
                </div>

                <div className="cf-btn-row">
                  <button type="submit" className="cf-btn cf-btn-primary" disabled={busyOp}>
                    {busyOp
                      ? 'Encrypting & Delegating Ciphertexts...'
                      : `Encrypt Locally & Delegate Blind Compute to ${isMobileRole ? 'Desktop Host' : 'Mobile Peer'}`}
                  </button>
                </div>
              </form>

              {calcHistory.length === 0 ? (
                <div className="cf-hint">
                  No delegated FHE jobs yet. Submit an encrypted job from Mobile (QR or Inline Twin) so Desktop evaluates
                  blindly on {backend.toUpperCase()} with zero <code>secretKey</code>, or submit here to delegate to the other peer.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {calcHistory.map((item) => {
                    if (item.viewKind === 'blind_host') {
                      return (
                        <div key={item.id} className="cf-result-banner cf-result-blind-host">
                          <div className="cf-msg-hdr">
                            <span>
                              <strong>Blind Compute Host</strong> for <strong>{item.clientRole}</strong>{' '}
                              (Client PK <code>#{String(item.clientKeyId).slice(0, 8)}</code>) via <strong>{item.evalBackend}</strong>
                            </span>
                            <span>
                              Host Eval: {item.evalMs.toFixed(2)} ms | Host Secret Key: NONE
                            </span>
                          </div>
                          <div className="cf-result-main cf-result-main-blind">
                            {item.circuitLabel} = [ENCRYPTED RLWE CIPHERTEXT — Host Cannot Decrypt]
                          </div>
                          <div className="cf-wire-meta">
                            Lucas-L313 Receipt: SIGNED &amp; RETURNED TO CLIENT | {item.ctPreview}
                          </div>
                          {item.revealedEcho && (
                            <div className="cf-show-tell-box">
                              Show &amp; Tell Echo from {item.revealedEcho.revealedBy} (sent back voluntarily after client decryption):{' '}
                              {item.revealedEcho.exprSummary} = {item.revealedEcho.decryptedVal}
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (item.status === 'awaiting_host') {
                      return (
                        <div key={item.id} className="cf-result-banner cf-result-pending">
                          <div className="cf-msg-hdr">
                            <span>
                              <strong>Key-Owner Client ({item.clientRole})</strong> &rarr; Awaiting Blind Compute Host
                            </span>
                            <span>
                              Local Encrypt: {item.encMs.toFixed(2)} ms
                            </span>
                          </div>
                          <div className="cf-result-main cf-result-main-pending">
                            {item.circuitLabel} &rarr; Ciphertexts + RelinKey broadcast (zero plaintext leaked)
                          </div>
                          <div className="cf-wire-meta">
                            Secret Key: LOCAL ONLY (#{String(item.clientKeyId).slice(0, 8)}) | {item.ctPreview}
                          </div>
                          {!isMobileRole && !embeddedTwin && !showTwin && (
                            <div className="cf-btn-row" style={{ marginTop: '4px' }}>
                              <button
                                type="button"
                                className="cf-btn cf-btn-emerald"
                                onClick={() => setShowTwin(true)}
                              >
                                Spawn Inline Mobile Pure-JS Host to Evaluate Blindly
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div key={item.id} className="cf-result-banner">
                        <div className="cf-msg-hdr">
                          <span>
                            Blindly Evaluated by <strong>{item.hostRole}</strong> via <strong>{item.evalBackend}</strong> &rarr;{' '}
                            <strong>Decrypted Locally</strong>
                          </span>
                          <span>
                            Enc: {item.encMs.toFixed(2)} ms | Host Eval: {item.evalMs.toFixed(2)} ms | Local Dec: {item.decMs.toFixed(2)} ms
                          </span>
                        </div>
                        <div className="cf-result-main">
                          {item.exprLabel} = {item.decryptedVal} (Oracle: {item.expectedOracle}, Err: {Math.abs(item.decryptedVal - item.expectedOracle)})
                        </div>
                        <div className="cf-wire-meta">
                          Secret Key: LOCAL ONLY (#{String(item.clientKeyId).slice(0, 8)}) | Noise budget: {item.noiseBudgetBits} bits | Lucas-L313 Receipt: {item.receiptOk ? 'VERIFIED' : 'INVALID'} | {item.ctPreview}
                        </div>
                        <div className="cf-btn-row" style={{ alignItems: 'center', marginTop: '2px' }}>
                          {!item.revealedToHost ? (
                            <>
                              <button
                                type="button"
                                className="cf-btn"
                                onClick={() => handleRevealToHost(item)}
                              >
                                Show &amp; Tell: Reveal Plaintext Result to Host
                              </button>
                              <span className="cf-hint">
                                Host ({item.hostRole}) currently sees ciphertext only.
                              </span>
                            </>
                          ) : (
                            <span className="cf-hint" style={{ color: '#d2a8ff' }}>
                              Show &amp; Tell plaintext echo sent back to Blind Host ({item.hostRole}).
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {selectedMode === 'fhe_chat' && (
                <div className="cf-field">
                  <label htmlFor={`${uidPrefix}-shift`} className="cf-label">
                    Optional Blind-Relay Homomorphic Byte Shift (applied directly on encrypted RLWE message)
                  </label>
                  <select
                    id={`${uidPrefix}-shift`}
                    className="cf-select"
                    value={relayShiftDelta}
                    onChange={(e) => setRelayShiftDelta(Number(e.target.value))}
                  >
                    <option value={0}>0 (Direct encrypted RLWE delivery)</option>
                    <option value={1}>+1 Homomorphic ASCII shift in transit (Enc(m) + Enc(1))</option>
                    <option value={2}>+2 Homomorphic ASCII shift in transit (Enc(m) + Enc(2))</option>
                  </select>
                </div>
              )}

              <div className="cf-chat-log" aria-live="polite">
                {messages.filter((m) => m.mode === selectedMode).length === 0 ? (
                  <div className="cf-hint">
                    Encrypted channel ready. Send a message from Desktop ({backend.toUpperCase()}) or Mobile (Pure-JS)
                    to inspect live ciphertexts, Lucas-L313 tags, and RLWE noise budgets.
                  </div>
                ) : (
                  messages
                    .filter((m) => m.mode === selectedMode)
                    .map((m) => (
                      <div
                        key={m.id}
                        className={`cf-msg ${m.senderRole === role ? 'cf-msg-self' : 'cf-msg-peer'}`}
                      >
                        <div className="cf-msg-hdr">
                          <span>
                            <strong>{m.senderRole === 'mobile' ? 'Mobile Pure-JS' : 'Desktop Host'}</strong>
                            {' '}({m.senderBackend} &rarr; {m.decBackend})
                          </span>
                          <span>
                            enc {m.encMs.toFixed(2)} ms | dec {m.decMs.toFixed(2)} ms
                          </span>
                        </div>
                        <div className="cf-msg-body">{m.text}</div>
                        <div className="cf-wire-meta">{m.wireSummary}</div>
                      </div>
                    ))
                )}
              </div>

              <form onSubmit={handleSendChat} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div className="cf-field">
                  <label htmlFor={`${uidPrefix}-chat-msg`} className="cf-label">
                    Message ({selectedMode === 'fhe_chat' ? 'Encrypted as 256-slot RLWE Polynomial' : 'Encrypted via Golden-ARX-512 + L_313 MAC'})
                  </label>
                  <input
                    id={`${uidPrefix}-chat-msg`}
                    name="message"
                    type="text"
                    className="cf-input"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    enterKeyHint="send"
                    maxLength={240}
                    required
                  />
                </div>
                <div className="cf-btn-row">
                  <button type="submit" className="cf-btn cf-btn-primary" disabled={busyOp}>
                    {busyOp ? 'Encrypting...' : `Encrypt & Send (${backend.toUpperCase()})`}
                  </button>
                </div>
              </form>
            </div>
          )}
        </section>
      </div>
    </div>
  );

  if (!isMobileRole && !embeddedTwin && showTwin) {
    return (
      <div className="cf-shell">
        <div className="cf-split-twin">
          <div>{mainContent}</div>
          <aside className="cf-mobile-frame" aria-label="Live Inline Mobile Pure-JS Bootstrap Twin">
            <CryptoFheNode
              forcedRole="mobile"
              forcedRoom={roomId}
              forcedMode={selectedMode}
              forcedSeedHex={seedHex}
              embeddedTwin={true}
              uidPrefix="mobtwin"
            />
          </aside>
        </div>
      </div>
    );
  }

  return mainContent;
}

export default function App() {
  return <CryptoFheNode />;
}
