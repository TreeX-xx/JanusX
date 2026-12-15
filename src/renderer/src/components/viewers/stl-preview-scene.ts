import {
  BufferAttribute, BufferGeometry, DirectionalLight, DoubleSide, HemisphereLight,
  Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Sphere, Vector3, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { StlMeshData } from './stl-preview.worker'

const initialDirection = new Vector3(1, -1, 0.8).normalize()

export function createStlPreviewScene(canvas: HTMLCanvasElement, model: StlMeshData, active: boolean, onContextLost: () => void) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(model.positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(model.normals, 3))
  if (model.colors) geometry.setAttribute('color', new BufferAttribute(model.colors, 3))
  geometry.boundingSphere = new Sphere(new Vector3(), 1)
  const material = new MeshStandardMaterial({
    color: model.colors ? 0xffffff : 0x8799af, vertexColors: Boolean(model.colors), side: DoubleSide,
  })
  const scene = new Scene()
  scene.add(new Mesh(geometry, material), new HemisphereLight(0xffffff, 0x8e9aaf, 1.6))
  const light = new DirectionalLight(0xffffff, 2)
  light.position.set(3, -2, 4)
  scene.add(light)

  const camera = new PerspectiveCamera(42, 1, 0.01, 1000)
  camera.up.set(0, 0, 1)
  const controls = new OrbitControls(camera, canvas)
  controls.enabled = active
  controls.minDistance = 0.15
  controls.maxDistance = 100
  let fitDistance = 0
  let frame = 0
  const draw = () => {
    if (active && fitDistance && !frame) frame = requestAnimationFrame(() => {
      frame = 0
      renderer.render(scene, camera)
    })
  }
  const reset = () => {
    controls.target.set(0, 0, 0)
    camera.position.copy(initialDirection).multiplyScalar(fitDistance || 4)
    controls.update()
    draw()
  }
  const resize = () => {
    if (!active) return
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    const halfFov = camera.fov * Math.PI / 360
    const nextFit = 1.12 / Math.sin(Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect)))
    if (!fitDistance) {
      fitDistance = nextFit
      reset()
    } else {
      camera.position.sub(controls.target).multiplyScalar(nextFit / fitDistance).add(controls.target)
      fitDistance = nextFit
      controls.update()
      draw()
    }
  }
  const contextLost = (event: Event) => {
    event.preventDefault()
    onContextLost()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  controls.addEventListener('change', draw)
  canvas.addEventListener('webglcontextlost', contextLost)
  resize()

  return {
    reset,
    setActive(value: boolean) {
      active = value
      controls.enabled = value
      if (value) resize()
      else { cancelAnimationFrame(frame); frame = 0 }
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      canvas.removeEventListener('webglcontextlost', contextLost)
      geometry.dispose()
      material.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
