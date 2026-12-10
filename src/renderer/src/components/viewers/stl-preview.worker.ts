import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'

export interface StlMeshData {
  positions: Float32Array<ArrayBuffer>
  normals: Float32Array<ArrayBuffer>
  colors?: Float32Array<ArrayBuffer>
}

function parseMesh(bytes: ArrayBuffer): StlMeshData {
  if (bytes.byteLength < 84) throw new Error('Incomplete STL')
  const faceCount = new DataView(bytes).getUint32(80, true)
  if (84 + faceCount * 50 !== bytes.byteLength) {
    // Validate the encoding before STLLoader can allocate from a malformed face count.
    const prefix = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 128))
    if (!/^\s*solid\b/.test(new TextDecoder().decode(prefix))) throw new Error('Invalid STL header')
    const solidOffset = prefix.indexOf(115) // The first byte of `solid`.
    if (solidOffset > 4) bytes = bytes.slice(solidOffset)
  }

  const geometry = new STLLoader().parse(bytes)
  const positions = geometry.getAttribute('position').array as StlMeshData['positions']
  if (!positions.length || positions.length % 9 !== 0) throw new Error('STL has no complete triangles')
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  const radius = max.distanceTo(min) / 2
  if (!Number.isFinite(radius) || radius <= 0) throw new Error('Invalid STL bounds')

  // Center and scale the preview to a unit sphere without changing the source file.
  const center = min.clone().add(max).multiplyScalar(0.5)
  for (let index = 0; index < positions.length; index += 3) {
    positions[index] = (positions[index] - center.x) / radius
    positions[index + 1] = (positions[index + 1] - center.y) / radius
    positions[index + 2] = (positions[index + 2] - center.z) / radius
  }
  geometry.computeVertexNormals()
  return {
    positions,
    normals: geometry.getAttribute('normal').array as StlMeshData['normals'],
    colors: geometry.getAttribute('color')?.array as StlMeshData['colors'],
  }
}

self.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    const mesh = parseMesh(data)
    const buffers = [mesh.positions.buffer, mesh.normals.buffer]
    if (mesh.colors) buffers.push(mesh.colors.buffer)
    self.postMessage(mesh, { transfer: buffers })
  } catch {
    self.postMessage(null)
  }
}
