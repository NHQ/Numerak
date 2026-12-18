import MANIFOLD_TORUS_WGSL from '../../../../engine/wgsl_libs/manifold_torus_intermanifold.wgsl?raw'
import {
  PHI,
  CHANNEL_LAYOUT,
  evalNegativeSpaceField,
  solveRayHalley3Step,
} from '../../../../engine/manifold_torus/ManifoldTorusGeneralEngine.js'

export const FULLSCREEN_BLIT_WGSL = /* wgsl */ `
struct BlitParams {
    width: u32,
    height: u32,
    _pad0: u32,
    _pad1: u32,
};

@group(0) @binding(0) var<uniform> blit: BlitParams;
@group(0) @binding(1) var<storage, read> pixels: array<u32>;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    var verts = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 3.0, -1.0),
        vec2<f32>(-1.0,  3.0)
    );
    let xy = verts[vid];
    var outV: VsOut;
    outV.pos = vec4<f32>(xy, 0.0, 1.0);
    outV.uv = vec2<f32>(0.5 * (xy.x + 1.0), 0.5 * (1.0 - xy.y));
    return outV;
}

@fragment
fn fs_main(inF: VsOut) -> @location(0) vec4<f32> {
    let px = min(u32(clamp(inF.uv.x, 0.0, 0.999999) * f32(blit.width)), blit.width - 1u);
    let py = min(u32(clamp(inF.uv.y, 0.0, 0.999999) * f32(blit.height)), blit.height - 1u);
    let packed = pixels[py * blit.width + px];
    let r = f32(packed & 255u) / 255.0;
    let g = f32((packed >> 8u) & 255u) / 255.0;
    let b = f32((packed >> 16u) & 255u) / 255.0;
    return vec4<f32>(r, g, b, 1.0);
}
`

// Hardware WebGPU triangle rasterizer + wireframe overlay matching the exact S^3 ray camera
export const MESH_RASTER_WGSL = /* wgsl */ `
struct MeshCameraUniforms {
    camPosAndFov: vec4<f32>,
    camRightAndAspect: vec4<f32>,
    camUpAndNear: vec4<f32>,
    camFwdAndFar: vec4<f32>,
    albedoAndWire: vec4<f32>,
};

@group(0) @binding(0) var<uniform> cam: MeshCameraUniforms;

struct VsOut {
    @builtin(position) clipPos: vec4<f32>,
    @location(0) worldPos: vec3<f32>,
    @location(1) worldNorm: vec3<f32>,
};

fn project_to_clip(p: vec3<f32>) -> vec4<f32> {
    let rel = p - cam.camPosAndFov.xyz;
    let vx = dot(rel, cam.camRightAndAspect.xyz);
    let vy = dot(rel, cam.camUpAndNear.xyz);
    let vz = dot(rel, cam.camFwdAndFar.xyz);
    let f = 1.0 / tan(0.5 * cam.camPosAndFov.w);
    let nearZ = cam.camUpAndNear.w;
    let farZ = cam.camFwdAndFar.w;
    let cx = (vx / max(cam.camRightAndAspect.w, 1e-4)) * f;
    let cy = vy * f;
    let cz = (vz - nearZ) * (farZ / max(farZ - nearZ, 1e-4));
    return vec4<f32>(cx, cy, cz, vz);
}

@vertex
fn vs_solid(@location(0) pos: vec3<f32>, @location(1) norm: vec3<f32>) -> VsOut {
    var o: VsOut;
    o.clipPos = project_to_clip(pos);
    o.worldPos = pos;
    o.worldNorm = norm;
    return o;
}

@fragment
fn fs_solid(inF: VsOut) -> @location(0) vec4<f32> {
    let viewDir = normalize(cam.camPosAndFov.xyz - inF.worldPos);
    var n = normalize(inF.worldNorm);
    if (dot(n, viewDir) < 0.0) { n = -n; }

    let lKey = normalize(vec3<f32>(0.58, 0.72, 0.38));
    let lFill = normalize(vec3<f32>(-0.65, 0.28, -0.70));
    let diffKey = max(0.0, dot(n, lKey));
    let diffFill = max(0.0, dot(n, lFill));
    let halfV = normalize(lKey + viewDir);
    let spec = pow(max(0.0, dot(n, halfV)), 40.0);
    let fres = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 2.8);

    let albedo = clamp(cam.albedoAndWire.xyz, vec3<f32>(0.08), vec3<f32>(0.98));
    let rgb = albedo * (0.20 + 0.80 * diffKey + 0.28 * diffFill)
        + vec3<f32>(0.98, 0.95, 0.88) * (0.42 * spec)
        + vec3<f32>(0.48, 0.76, 1.00) * (0.30 * fres);
    return vec4<f32>(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}

@vertex
fn vs_wire(@location(0) pos: vec3<f32>) -> @builtin(position) vec4<f32> {
    var cp = project_to_clip(pos);
    cp.z = cp.z - 0.0008 * cp.w;
    return cp;
}

@fragment
fn fs_wire() -> @location(0) vec4<f32> {
    return vec4<f32>(0.32, 0.88, 1.0, 0.55);
}
`

// Glowing cyan billboard points for visualizing the 3D regression target silhouette live
export const TARGET_POINTS_WGSL = /* wgsl */ `
struct MeshCameraUniforms {
    camPosAndFov: vec4<f32>,
    camRightAndAspect: vec4<f32>,
    camUpAndNear: vec4<f32>,
    camFwdAndFar: vec4<f32>,
    albedoAndWire: vec4<f32>,
};

@group(0) @binding(0) var<uniform> cam: MeshCameraUniforms;
@group(0) @binding(1) var<storage, read> targetPts: array<vec4<f32>>;

struct PtOut {
    @builtin(position) clipPos: vec4<f32>,
    @location(0) localUv: vec2<f32>,
};

@vertex
fn vs_pt(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> PtOut {
    var quad = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0), vec2<f32>( 1.0, -1.0), vec2<f32>( 1.0,  1.0),
        vec2<f32>(-1.0, -1.0), vec2<f32>( 1.0,  1.0), vec2<f32>(-1.0,  1.0)
    );
    let q = quad[vid];
    let center = targetPts[iid].xyz;
    let rel = center - cam.camPosAndFov.xyz;
    let vx = dot(rel, cam.camRightAndAspect.xyz);
    let vy = dot(rel, cam.camUpAndNear.xyz);
    let vz = dot(rel, cam.camFwdAndFar.xyz);
    let f = 1.0 / tan(0.5 * cam.camPosAndFov.w);
    let nearZ = cam.camUpAndNear.w;
    let farZ = cam.camFwdAndFar.w;
    let aspect = max(cam.camRightAndAspect.w, 1e-4);
    let ptSize: f32 = 0.013;
    let cx = (vx / aspect) * f + (q.x * ptSize / aspect) * vz;
    let cy = vy * f + (q.y * ptSize) * vz;
    let cz = (vz - nearZ) * (farZ / max(farZ - nearZ, 1e-4));
    var outP: PtOut;
    outP.clipPos = vec4<f32>(cx, cy, cz, vz);
    outP.localUv = q;
    return outP;
}

@fragment
fn fs_pt(inP: PtOut) -> @location(0) vec4<f32> {
    let r2 = dot(inP.localUv, inP.localUv);
    if (r2 > 1.0) { discard; }
    let core = exp(-r2 * 3.2);
    return vec4<f32>(0.24, 0.92, 1.0, 0.85 * core);
}
`

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1.0
  return [v[0] / l, v[1] / l, v[2] / l]
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
}

export function buildCameraBasis(yaw, pitch, distance, target = [0, 0, 0], fovDeg = 42) {
  const cosP = Math.cos(pitch)
  const sinP = Math.sin(pitch)
  const sinY = Math.sin(yaw)
  const cosY = Math.cos(yaw)
  const pos = [
    target[0] + sinY * cosP * distance,
    target[1] + sinP * distance,
    target[2] + cosY * cosP * distance,
  ]
  const fwd = norm3([target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]])
  const upHint = [0, 1, 0]
  let right = cross3(fwd, upHint)
  if (Math.hypot(right[0], right[1], right[2]) < 1e-6) {
    right = [1, 0, 0]
  } else {
    right = norm3(right)
  }
  const up = norm3(cross3(right, fwd))
  const fovRad = (fovDeg * Math.PI) / 180.0
  return { pos, right, up, fwd, fovRad, seamZ: PHI }
}

export function packSceneUniforms({ width, height, instanceCount, cameraBasis, diaphanousMode = 0, timeSec = 0 }) {
  const buf = new ArrayBuffer(80)
  const f32 = new Float32Array(buf)
  const u32 = new Uint32Array(buf)
  const aspect = width / Math.max(1, height)

  f32[0] = cameraBasis.pos[0]
  f32[1] = cameraBasis.pos[1]
  f32[2] = cameraBasis.pos[2]
  f32[3] = cameraBasis.fovRad

  f32[4] = cameraBasis.right[0]
  f32[5] = cameraBasis.right[1]
  f32[6] = cameraBasis.right[2]
  f32[7] = aspect

  f32[8] = cameraBasis.up[0]
  f32[9] = cameraBasis.up[1]
  f32[10] = cameraBasis.up[2]
  f32[11] = timeSec

  f32[12] = cameraBasis.fwd[0]
  f32[13] = cameraBasis.fwd[1]
  f32[14] = cameraBasis.fwd[2]
  f32[15] = cameraBasis.seamZ

  u32[16] = width >>> 0
  u32[17] = height >>> 0
  u32[18] = Math.min(256, Math.max(1, instanceCount)) >>> 0
  u32[19] = (diaphanousMode ? 1 : 0) >>> 0
  return buf
}

export function packMeshCameraUniforms({ width, height, cameraBasis, albedo = [0.92, 0.74, 0.24], wireFlag = 0 }) {
  const f32 = new Float32Array(20)
  const aspect = width / Math.max(1, height)
  f32[0] = cameraBasis.pos[0]
  f32[1] = cameraBasis.pos[1]
  f32[2] = cameraBasis.pos[2]
  f32[3] = cameraBasis.fovRad
  f32[4] = cameraBasis.right[0]
  f32[5] = cameraBasis.right[1]
  f32[6] = cameraBasis.right[2]
  f32[7] = aspect
  f32[8] = cameraBasis.up[0]
  f32[9] = cameraBasis.up[1]
  f32[10] = cameraBasis.up[2]
  f32[11] = 0.05 // nearZ
  f32[12] = cameraBasis.fwd[0]
  f32[13] = cameraBasis.fwd[1]
  f32[14] = cameraBasis.fwd[2]
  f32[15] = 60.0 // farZ
  f32[16] = albedo[0]
  f32[17] = albedo[1]
  f32[18] = albedo[2]
  f32[19] = wireFlag
  return f32
}

export function packInstanceTransforms(instances) {
  const count = Math.min(256, Math.max(1, instances.length))
  const f32 = new Float32Array(count * 8)
  for (let i = 0; i < count; i++) {
    const inst = instances[i]
    const off = i * 8
    f32[off + 0] = inst.pos[0] || 0
    f32[off + 1] = inst.pos[1] || 0
    f32[off + 2] = inst.pos[2] || 0
    f32[off + 3] = inst.scale || 1.0
    f32[off + 4] = inst.boundRadius || 2.15
    f32[off + 5] = i
    f32[off + 6] = inst.seed || 0
    f32[off + 7] = 0
  }
  return f32
}

export function packInstanceChannels(instances) {
  const count = Math.min(256, Math.max(1, instances.length))
  const f32 = new Float32Array(count * 40)
  for (let i = 0; i < count; i++) {
    const ch = instances[i].channels
    const base = i * 40
    for (let k = 0; k < 40; k++) {
      f32[base + k] = Number.isFinite(ch[k]) ? ch[k] : 0
    }
  }
  return f32
}

export async function createWebGpuPolyhedraContext(canvas, width, height, maxInstances = 16) {
  if (!navigator.gpu) {
    throw new Error('WebGPU API is unavailable in this browser.')
  }
  const adapter =
    (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })) ||
    (await navigator.gpu.requestAdapter())
  if (!adapter) {
    throw new Error('No WebGPU adapter found.')
  }
  const device = await adapter.requestDevice()

  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('webgpu')
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode: 'opaque' })

  const computeModule = device.createShaderModule({ code: MANIFOLD_TORUS_WGSL })
  if (typeof computeModule.getCompilationInfo === 'function') {
    const info = await computeModule.getCompilationInfo()
    const errs = (info?.messages || []).filter((m) => m.type === 'error')
    if (errs.length > 0) {
      throw new Error(`WGSL compile error: ${errs.map((e) => `L${e.lineNum}: ${e.message}`).join('; ')}`)
    }
  }
  const blitModule = device.createShaderModule({ code: FULLSCREEN_BLIT_WGSL })
  const meshModule = device.createShaderModule({ code: MESH_RASTER_WGSL })
  const ptsModule = device.createShaderModule({ code: TARGET_POINTS_WGSL })

  const computeBgl = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    ],
  })

  const computePipeline = device.createComputePipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [computeBgl] }),
    compute: { module: computeModule, entryPoint: 'main' },
  })

  const renderPipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: blitModule, entryPoint: 'vs_main' },
    fragment: {
      module: blitModule,
      entryPoint: 'fs_main',
      targets: [{ format }],
    },
    primitive: { topology: 'triangle-list' },
  })

  // Hardware triangle rasterizer pipeline (solid + wireframe + depth texture)
  const depthTexture = device.createTexture({
    size: [width, height],
    format: 'depth24plus',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  })

  const meshSolidPipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: {
      module: meshModule,
      entryPoint: 'vs_solid',
      buffers: [
        { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
        { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] },
      ],
    },
    fragment: {
      module: meshModule,
      entryPoint: 'fs_solid',
      targets: [{ format }],
    },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { depthWriteEnabled: true, depthCompare: 'less', format: 'depth24plus' },
  })

  const meshWirePipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: {
      module: meshModule,
      entryPoint: 'vs_wire',
      buffers: [
        { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
      ],
    },
    fragment: {
      module: meshModule,
      entryPoint: 'fs_wire',
      targets: [
        {
          format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        },
      ],
    },
    primitive: { topology: 'line-list' },
    depthStencil: { depthWriteEnabled: false, depthCompare: 'less-equal', format: 'depth24plus' },
  })

  // Target point-cloud overlay pipeline (no depth buffer required — alpha-blended onto SDF or Mesh!)
  const targetPtsPipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: ptsModule, entryPoint: 'vs_pt' },
    fragment: {
      module: ptsModule,
      entryPoint: 'fs_pt',
      targets: [
        {
          format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        },
      ],
    },
    primitive: { topology: 'triangle-list' },
  })

  const uniformBuf = device.createBuffer({
    size: 80,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const meshCamBuf = device.createBuffer({
    size: 80,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const blitBuf = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const capInst = Math.max(16, maxInstances)
  const transformBuf = device.createBuffer({
    size: capInst * 32,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const channelBuf = device.createBuffer({
    size: capInst * 160,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const fbBuf = device.createBuffer({
    size: width * height * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })

  const maxTargetPts = 512
  const targetPtsBuf = device.createBuffer({
    size: maxTargetPts * 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  let targetPtsCount = 0

  const computeBindGroup = device.createBindGroup({
    layout: computeBgl,
    entries: [
      { binding: 0, resource: { buffer: uniformBuf } },
      { binding: 1, resource: { buffer: transformBuf } },
      { binding: 2, resource: { buffer: channelBuf } },
      { binding: 3, resource: { buffer: fbBuf } },
    ],
  })

  const blitBindGroup = device.createBindGroup({
    layout: renderPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: blitBuf } },
      { binding: 1, resource: { buffer: fbBuf } },
    ],
  })

  const meshSolidBindGroup = device.createBindGroup({
    layout: meshSolidPipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: meshCamBuf } }],
  })
  const meshWireBindGroup = device.createBindGroup({
    layout: meshWirePipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: meshCamBuf } }],
  })
  const targetPtsBindGroup = device.createBindGroup({
    layout: targetPtsPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: meshCamBuf } },
      { binding: 1, resource: { buffer: targetPtsBuf } },
    ],
  })

  device.queue.writeBuffer(blitBuf, 0, new Uint32Array([width, height, 0, 0]))

  // Dynamic baked mesh GPU buffers
  let meshPosBuf = null
  let meshNormBuf = null
  let meshIdxBuf = null
  let meshWireIdxBuf = null
  let meshIdxCount = 0
  let meshWireIdxCount = 0

  function uploadBakedMesh(mesh) {
    meshPosBuf?.destroy()
    meshNormBuf?.destroy()
    meshIdxBuf?.destroy()
    meshWireIdxBuf?.destroy()
    meshPosBuf = null
    meshNormBuf = null
    meshIdxBuf = null
    meshWireIdxBuf = null
    meshIdxCount = 0
    meshWireIdxCount = 0
    if (!mesh || !mesh.positions || !mesh.indices || mesh.indices.length === 0) return

    meshPosBuf = device.createBuffer({
      size: Math.max(16, mesh.positions.byteLength),
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    })
    meshNormBuf = device.createBuffer({
      size: Math.max(16, mesh.normals.byteLength),
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    })
    meshIdxBuf = device.createBuffer({
      size: Math.max(16, mesh.indices.byteLength),
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    })
    device.queue.writeBuffer(meshPosBuf, 0, mesh.positions)
    device.queue.writeBuffer(meshNormBuf, 0, mesh.normals)
    device.queue.writeBuffer(meshIdxBuf, 0, mesh.indices)
    meshIdxCount = mesh.indices.length

    // Build wireframe line-list index buffer (3 edges per triangle)
    const triCount = Math.floor(mesh.indices.length / 3)
    const wireIdx = new Uint32Array(triCount * 6)
    for (let t = 0; t < triCount; t++) {
      const a = mesh.indices[t * 3]
      const b = mesh.indices[t * 3 + 1]
      const c = mesh.indices[t * 3 + 2]
      const o = t * 6
      wireIdx[o] = a; wireIdx[o + 1] = b
      wireIdx[o + 2] = b; wireIdx[o + 3] = c
      wireIdx[o + 4] = c; wireIdx[o + 5] = a
    }
    meshWireIdxBuf = device.createBuffer({
      size: Math.max(16, wireIdx.byteLength),
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    })
    device.queue.writeBuffer(meshWireIdxBuf, 0, wireIdx)
    meshWireIdxCount = wireIdx.length
  }

  function uploadTargetPoints(surfacePoints) {
    if (!Array.isArray(surfacePoints) || surfacePoints.length === 0) {
      targetPtsCount = 0
      return
    }
    const count = Math.min(maxTargetPts, surfacePoints.length)
    const f32 = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const p = surfacePoints[i].p || surfacePoints[i]
      f32[i * 4 + 0] = p[0]
      f32[i * 4 + 1] = p[1]
      f32[i * 4 + 2] = p[2]
      f32[i * 4 + 3] = 1.0
    }
    device.queue.writeBuffer(targetPtsBuf, 0, f32)
    targetPtsCount = count
  }

  function renderFrame({ cameraBasis, instances, diaphanousMode = 0, timeSec = 0, showTargetOverlay = false }) {
    const uBytes = packSceneUniforms({
      width,
      height,
      instanceCount: instances.length,
      cameraBasis,
      diaphanousMode,
      timeSec,
    })
    const xfArr = packInstanceTransforms(instances)
    const chArr = packInstanceChannels(instances)

    device.queue.writeBuffer(uniformBuf, 0, uBytes)
    device.queue.writeBuffer(transformBuf, 0, xfArr)
    device.queue.writeBuffer(channelBuf, 0, chArr)
    if (showTargetOverlay && targetPtsCount > 0) {
      device.queue.writeBuffer(meshCamBuf, 0, packMeshCameraUniforms({ width, height, cameraBasis }))
    }

    const encoder = device.createCommandEncoder()
    const cpass = encoder.beginComputePass()
    cpass.setPipeline(computePipeline)
    cpass.setBindGroup(0, computeBindGroup)
    cpass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8))
    cpass.end()

    const rpass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0.03, g: 0.04, b: 0.07, a: 1 },
        },
      ],
    })
    rpass.setPipeline(renderPipeline)
    rpass.setBindGroup(0, blitBindGroup)
    rpass.draw(3)

    if (showTargetOverlay && targetPtsCount > 0) {
      rpass.setPipeline(targetPtsPipeline)
      rpass.setBindGroup(0, targetPtsBindGroup)
      rpass.draw(6, targetPtsCount)
    }
    rpass.end()

    device.queue.submit([encoder.finish()])
  }

  function renderBakedMeshFrame({ cameraBasis, albedo, showWireframe = false, showTargetOverlay = false }) {
    const camF32 = packMeshCameraUniforms({
      width,
      height,
      cameraBasis,
      albedo,
      wireFlag: showWireframe ? 1 : 0,
    })
    device.queue.writeBuffer(meshCamBuf, 0, camF32)

    const view = context.getCurrentTexture().createView()
    const encoder = device.createCommandEncoder()
    const rpass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view,
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0.035, g: 0.045, b: 0.082, a: 1 },
        },
      ],
      depthStencilAttachment: {
        view: depthTexture.createView(),
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    })

    if (meshPosBuf && meshNormBuf && meshIdxBuf && meshIdxCount > 0) {
      rpass.setPipeline(meshSolidPipeline)
      rpass.setBindGroup(0, meshSolidBindGroup)
      rpass.setVertexBuffer(0, meshPosBuf)
      rpass.setVertexBuffer(1, meshNormBuf)
      rpass.setIndexBuffer(meshIdxBuf, 'uint32')
      rpass.drawIndexed(meshIdxCount)

      if (showWireframe && meshWireIdxBuf && meshWireIdxCount > 0) {
        rpass.setPipeline(meshWirePipeline)
        rpass.setBindGroup(0, meshWireBindGroup)
        rpass.setVertexBuffer(0, meshPosBuf)
        rpass.setIndexBuffer(meshWireIdxBuf, 'uint32')
        rpass.drawIndexed(meshWireIdxCount)
      }
    }
    rpass.end()

    if (showTargetOverlay && targetPtsCount > 0) {
      const ovPass = encoder.beginRenderPass({
        colorAttachments: [{ view, loadOp: 'load', storeOp: 'store' }],
      })
      ovPass.setPipeline(targetPtsPipeline)
      ovPass.setBindGroup(0, targetPtsBindGroup)
      ovPass.draw(6, targetPtsCount)
      ovPass.end()
    }

    device.queue.submit([encoder.finish()])
  }

  function dispose() {
    uniformBuf.destroy()
    meshCamBuf.destroy()
    blitBuf.destroy()
    transformBuf.destroy()
    channelBuf.destroy()
    fbBuf.destroy()
    targetPtsBuf.destroy()
    depthTexture.destroy()
    meshPosBuf?.destroy()
    meshNormBuf?.destroy()
    meshIdxBuf?.destroy()
    meshWireIdxBuf?.destroy()
    device.destroy()
  }

  return {
    device,
    adapter,
    width,
    height,
    renderFrame,
    renderBakedMeshFrame,
    uploadBakedMesh,
    uploadTargetPoints,
    dispose,
  }
}

/**
 * Lightweight CPU fallback raymarcher onto a 2D canvas if WebGPU is unavailable.
 */
export function renderCpuFallbackFrame(canvas, cameraBasis, channels) {
  const w = 192
  const h = 144
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const img = ctx.createImageData(w, h)
  const data = img.data
  const aspect = w / h
  const halfH = Math.tan(0.5 * cameraBasis.fovRad)
  const lKey = norm3([0.58, 0.72, 0.38])
  const lFill = norm3([-0.65, 0.28, -0.70])
  const alb = [
    Math.min(0.98, Math.max(0.08, channels[CHANNEL_LAYOUT.ALBEDO_R] || 0.85)),
    Math.min(0.98, Math.max(0.08, channels[CHANNEL_LAYOUT.ALBEDO_G] || 0.68)),
    Math.min(0.98, Math.max(0.08, channels[CHANNEL_LAYOUT.ALBEDO_B] || 0.30)),
  ]
  const ro = cameraBasis.pos
  const rBound = 2.25

  for (let py = 0; py < h; py++) {
    const vNdc = 1.0 - ((py + 0.5) / h) * 2.0
    for (let px = 0; px < w; px++) {
      const uNdc = ((px + 0.5) / w) * 2.0 - 1.0
      const rd = norm3([
        cameraBasis.fwd[0] + cameraBasis.right[0] * (uNdc * aspect * halfH) + cameraBasis.up[0] * (vNdc * halfH),
        cameraBasis.fwd[1] + cameraBasis.right[1] * (uNdc * aspect * halfH) + cameraBasis.up[1] * (vNdc * halfH),
        cameraBasis.fwd[2] + cameraBasis.right[2] * (uNdc * aspect * halfH) + cameraBasis.up[2] * (vNdc * halfH),
      ])

      const b = ro[0] * rd[0] + ro[1] * rd[1] + ro[2] * rd[2]
      const c = ro[0] * ro[0] + ro[1] * ro[1] + ro[2] * ro[2] - rBound * rBound
      const disc = b * b - c
      let rCol = 10
      let gCol = 14
      let bCol = 26

      if (disc >= 0) {
        const sq = Math.sqrt(disc)
        const tStart = Math.max(0.01, -b - sq)
        const tEnd = -b + sq
        if (tEnd > tStart) {
          const steps = 36
          const dt = (tEnd - tStart) / steps
          let tPrev = tStart
          let fPrev = evalNegativeSpaceField(
            ro[0] + tPrev * rd[0],
            ro[1] + tPrev * rd[1],
            ro[2] + tPrev * rd[2],
            channels,
          ).value

          for (let s = 1; s <= steps; s++) {
            const tCurr = tStart + s * dt
            const fCurr = evalNegativeSpaceField(
              ro[0] + tCurr * rd[0],
              ro[1] + tCurr * rd[1],
              ro[2] + tCurr * rd[2],
              channels,
            ).value
            if (fPrev * fCurr <= 0 || fCurr <= 0) {
              const solved = solveRayHalley3Step(ro, rd, 0.5 * (tPrev + tCurr), channels, -1, tPrev, tCurr)
              const view = [-rd[0], -rd[1], -rd[2]]
              let nx = solved.normal[0]
              let ny = solved.normal[1]
              let nz = solved.normal[2]
              if (nx * view[0] + ny * view[1] + nz * view[2] < 0) {
                nx = -nx; ny = -ny; nz = -nz
              }
              const diffKey = Math.max(0, nx * lKey[0] + ny * lKey[1] + nz * lKey[2])
              const diffFill = Math.max(0, nx * lFill[0] + ny * lFill[1] + nz * lFill[2])
              const hv = norm3([lKey[0] + view[0], lKey[1] + view[1], lKey[2] + view[2]])
              const spec = Math.pow(Math.max(0, nx * hv[0] + ny * hv[1] + nz * hv[2]), 36)
              const fres = Math.pow(1.0 - Math.max(0, Math.min(1, nx * view[0] + ny * view[1] + nz * view[2])), 2.6)
              const light = 0.22 + 0.82 * diffKey + 0.28 * diffFill
              rCol = Math.min(255, Math.round((alb[0] * light + 0.45 * spec + 0.16 * fres) * 255))
              gCol = Math.min(255, Math.round((alb[1] * light + 0.43 * spec + 0.26 * fres) * 255))
              bCol = Math.min(255, Math.round((alb[2] * light + 0.40 * spec + 0.34 * fres) * 255))
              break
            }
            tPrev = tCurr
            fPrev = fCurr
          }
        }
      }

      const idx = (py * w + px) * 4
      data[idx] = rCol
      data[idx + 1] = gCol
      data[idx + 2] = bCol
      data[idx + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}
