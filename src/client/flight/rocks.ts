import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { type Rock, surfaceFactor } from '../../sim/belt.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'
import { distance } from '../../sim/math/vec3.ts'
import { rockVisibleWithin } from '../../sim/sensors/sight.ts'

/** How finely a rock is modelled, by distance measured in rock sizes. */
const DETAIL = [
  { within: 6, detail: 44 },
  { within: 25, detail: 20 },
  { within: Infinity, detail: 9 },
]

/** The rocks near enough to make out. Only their sunlit side shows, and they fade with distance. */
export function createRocks(sun: THREE.Vector3) {
  const group = new THREE.Group()
  const shown = new Map<string, { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; detail: number }>()

  const remove = (id: string) => {
    const mesh = shown.get(id)?.mesh
    if (!mesh) return
    group.remove(mesh)
    mesh.geometry.dispose()
    mesh.material.dispose()
    shown.delete(id)
  }

  return {
    group,
    /** Places every visible rock relative to the ship. Doing the subtraction here, in 64-bit numbers, is what stops jitter. */
    update(rocks: Iterable<Rock>, ship: Vec3): void {
      const known = new Set<string>()
      for (const rock of rocks) {
        known.add(rock.id)
        const range = distance(rock.position, ship)
        const limit = rockVisibleWithin(rock) * 1.25
        let entry = shown.get(rock.id)
        if (range > limit) {
          remove(rock.id)
          continue
        }
        const { detail } = DETAIL.find(({ within }) => range / rock.radiusM < within)!
        if (!entry) {
          entry = { mesh: new THREE.Mesh(rockGeometry(rock.seed, detail), rockMaterial(sun, rock.seed)), detail }
          group.add(entry.mesh)
          shown.set(rock.id, entry)
        } else if (entry.detail !== detail) {
          entry.mesh.geometry.dispose()
          entry.mesh.geometry = rockGeometry(rock.seed, detail)
          entry.detail = detail
        }
        entry.mesh.scale.setScalar(rock.radiusM)
        entry.mesh.position.set(rock.position.x - ship.x, rock.position.y - ship.y, rock.position.z - ship.z)
        const fade = 1 - THREE.MathUtils.smoothstep(range, limit * 0.15, limit)
        entry.mesh.material.uniforms.brightness.value = 0.03 + 0.97 * fade ** 1.5
      }
      for (const id of shown.keys()) if (!known.has(id)) remove(id)
    },
  }
}

const balls = new Map<number, THREE.BufferGeometry>()

/** A ball made of triangles that share their corners, so that it can be shaded smoothly. */
function ball(detail: number): THREE.BufferGeometry {
  let geometry = balls.get(detail)
  if (!geometry) {
    const separate = new THREE.IcosahedronGeometry(1, detail)
    separate.deleteAttribute('normal')
    separate.deleteAttribute('uv')
    balls.set(detail, (geometry = mergeVertices(separate, 1e-5)))
  }
  return geometry
}

function rockGeometry(seed: number, detail: number): THREE.BufferGeometry {
  const geometry = ball(detail).clone()
  const position = geometry.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const direction = { x: position.getX(i), y: position.getY(i), z: position.getZ(i) }
    // The same function the server uses for hits and hiding, so what you see is what is there.
    const r = surfaceFactor(seed, direction)
    position.setXYZ(i, direction.x * r, direction.y * r, direction.z * r)
  }
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}

function rockMaterial(sun: THREE.Vector3, seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      sun: { value: sun },
      brightness: { value: 1 },
      offset: { value: new THREE.Vector3(seed % 97, seed % 89, seed % 83) },
      shade: { value: 0.75 + ((seed >> 8) % 100) / 200 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPlace;
      varying vec3 vNormal;
      varying vec3 vToCamera;
      void main() {
        vPlace = position;
        vNormal = mat3(modelMatrix) * normal;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vToCamera = cameraPosition - world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 sun;
      uniform vec3 offset;
      uniform float brightness;
      uniform float shade;
      varying vec3 vPlace;
      varying vec3 vNormal;
      varying vec3 vToCamera;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
          f.z);
      }
      // Bumps too small to see at this distance are left out, because they would only sparkle.
      float bumps(vec3 p, float pixel) {
        float total = 0.0;
        float size = 0.022;
        float frequency = 11.0;
        for (int i = 0; i < 5; i++) {
          float seen = 1.0 - smoothstep(0.15, 0.5, pixel * frequency);
          if (seen <= 0.0) break;
          total += seen * size * noise(p * frequency);
          size *= 0.5;
          frequency *= 2.1;
        }
        return total;
      }
      void main() {
        vec3 p = vPlace + offset;
        float pixel = length(fwidth(vPlace));
        vec3 normal = normalize(vNormal);
        float e = max(pixel, 0.0004);
        float here = bumps(p, pixel);
        vec3 slope = vec3(bumps(p + vec3(e, 0, 0), pixel), bumps(p + vec3(0, e, 0), pixel), bumps(p + vec3(0, 0, e), pixel)) - here;
        slope /= e;
        normal = normalize(normal - 1.3 * (slope - normal * dot(slope, normal)));
        float lit = max(0.0, dot(normal, sun));
        float seen = max(0.05, dot(normal, normalize(vToCamera)));
        // Dusty, airless ground: bright right up to the edge of the disc, then black. No light at all on the night side.
        float light = lit * mix(1.0, 1.6 / (lit + seen), 0.45);
        float tone = shade * (0.8 + 0.4 * noise(p * 3.0));
        gl_FragColor = vec4(vec3(0.150, 0.143, 0.134) * tone * light * brightness, 1.0);
        #include <colorspace_fragment>
      }`,
  })
}
