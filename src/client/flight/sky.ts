import * as THREE from 'three'
import { createRng } from '../../sim/math/rng.ts'

/** Stars and the sun. They are so far away that only their direction matters, so they are drawn first, behind everything. */
export function createSky(sun: THREE.Vector3): THREE.Object3D {
  const sky = new THREE.Group()
  sky.add(createStars(), createSun(sun))
  return sky
}

function createStars(): THREE.Points {
  const rng = createRng(2701)
  const positions: number[] = []
  const colors: number[] = []
  const sizes: number[] = []
  const addStar = (direction: THREE.Vector3, brightness: number) => {
    direction.multiplyScalar(1000)
    positions.push(direction.x, direction.y, direction.z)
    // Real stars run from orange to blue-white, but only the bright ones show any colour.
    const warmth = rng.normal() * 0.12 * Math.min(1, brightness * 2)
    colors.push(brightness * (1 + warmth), brightness, brightness * (1 - warmth))
    sizes.push(brightness > 0.7 ? 2.1 : brightness > 0.35 ? 1.6 : 1.2)
  }
  const anywhere = () => {
    const { x, y, z } = rng.direction()
    return new THREE.Vector3(x, y, z)
  }
  // For every bright star there are many more faint ones.
  for (let i = 0; i < 3200; i++) addStar(anywhere(), Math.min(1, 0.09 * (1 - rng.next()) ** -0.62))
  // The Milky Way: a band of faint stars, tilted against the belt.
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.05, 0.3, 0.45))
  for (let i = 0; i < 5200; i++) {
    const around = rng.range(0, 2 * Math.PI)
    const thickness = 0.13 * (1 + 0.6 * Math.cos(around))
    const direction = new THREE.Vector3(Math.cos(around), rng.normal() * thickness, Math.sin(around)).normalize()
    addStar(direction.applyQuaternion(tilt), rng.range(0.04, 0.17))
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1))
  const material = new THREE.ShaderMaterial({
    uniforms: { dotsPerPixel: { value: window.devicePixelRatio || 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float size;
      uniform float dotsPerPixel;
      varying vec3 vColor;
      void main() {
        vColor = color;
        gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
        gl_PointSize = size * dotsPerPixel;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float edge = 1.0 - smoothstep(0.6, 1.0, length(gl_PointCoord * 2.0 - 1.0));
        gl_FragColor = vec4(vColor * edge, 1.0);
        #include <colorspace_fragment>
      }`,
    depthTest: false,
    depthWrite: false,
  })
  const stars = new THREE.Points(geometry, material)
  stars.frustumCulled = false
  stars.renderOrder = -2
  return stars
}

/** At this distance the sun is a fifth of a degree across: a small, painfully bright disc. */
function createSun(direction: THREE.Vector3): THREE.Sprite {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const glow = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  glow.addColorStop(0, 'rgba(255,255,255,1)')
  glow.addColorStop(0.045, 'rgba(255,253,248,1)')
  glow.addColorStop(0.075, 'rgba(255,248,236,0.34)')
  glow.addColorStop(0.2, 'rgba(255,244,228,0.09)')
  glow.addColorStop(1, 'rgba(255,240,220,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, size, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.SpriteMaterial({
    map: texture,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    // Sprites are normally drawn last. This one must be behind the rocks.
    transparent: false,
  })
  const sprite = new THREE.Sprite(material)
  sprite.position.copy(direction).multiplyScalar(1000)
  sprite.scale.setScalar(150)
  sprite.renderOrder = -1
  return sprite
}
