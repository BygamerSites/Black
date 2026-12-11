import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Physics } from '../engine/physics'
import { CONFIG } from './config'

export type EnemySpawn = { position: THREE.Vector3; patrol: number }
export type Island = { x: number; z: number; top: number; r: number; cores: number; decor?: boolean }
export type DroneRoute = { center: THREE.Vector3; radius: number; phase: number; dir: 1 | -1 }

// Kept as a tiny pure helper for the starter's level tests and future level tooling.
export const ISLANDS: Island[] = [{ x: 0, z: 0, top: 0, r: 7, cores: 2 }, { x: 15, z: 3, top: 1.5, r: 4, cores: 2 }]
export function rng(seed: number): () => number {
  let value = seed >>> 0
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0
    return value / 0x100000000
  }
}
export function planStones(a: Island, b: Island): { x: number; z: number; top: number }[] {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz)
  const gap = d - a.r - b.r
  const count = Math.max(0, Math.ceil(gap / 2.3) - 1)
  return Array.from({ length: count }, (_, i) => { const t = (i + 1) / (count + 1); return { x: a.x + dx * t, z: a.z + dz * t, top: a.top + (b.top - a.top) * t } })
}

const COVER = new THREE.Color('#26323a')
const WALL = new THREE.Color('#111c22')
const FLOOR = new THREE.Color('#20282c')
const ORANGE = new THREE.Color('#ff6a32')
const LAMP = new THREE.Color('#ffc98a')
const MODEL_URL = '/manus-storage/public/game/sha256/19279d9cc7eecc060d712ab1a1e233c4d9d74b140f2323f09bc5a449a59d9ce8.glb'

export class World {
  readonly scene = new THREE.Scene()
  readonly sun: THREE.DirectionalLight
  readonly spawn = new THREE.Vector3(0, CONFIG.player.halfHeight + CONFIG.player.radius + 0.03, 12)
  readonly objective = new THREE.Vector3(0, 1.1, -66)
  readonly enemySpawns: EnemySpawn[] = []
  private readonly dynamicLights: THREE.PointLight[] = []
  private barricades: THREE.Object3D[] = []

  constructor(private readonly physics: Physics, shadowMapSize: number) {
    this.scene.background = new THREE.Color('#071016')
    this.scene.fog = new THREE.Fog('#071016', 18, 105)
    this.scene.add(new THREE.HemisphereLight('#9bb8c8', '#111318', 1.1))
    this.sun = new THREE.DirectionalLight('#dceaff', 1.4)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(shadowMapSize, shadowMapSize)
    this.sun.shadow.camera.left = -24; this.sun.shadow.camera.right = 24; this.sun.shadow.camera.top = 30; this.sun.shadow.camera.bottom = -30
    this.sun.position.set(12, 28, 10)
    this.scene.add(this.sun, this.sun.target)
    this.addFloor()
    this.addWalls()
    this.addRoomDetails()
    this.addObjective()
    this.addEnemySpawns()
    void this.loadBarricade()
  }

  update(_dt: number, focus: THREE.Vector3): void {
    this.sun.position.set(focus.x + 14, focus.y + 24, focus.z + 10)
    this.sun.target.position.copy(focus)
    for (const light of this.dynamicLights) light.intensity = 1.15 + Math.sin(performance.now() * 0.002 + light.position.z) * 0.08
  }
  stepMovers(_elapsed: number): void {}

  private addFloor(): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(30, 0.2, 100), mat(FLOOR, 0.95))
    mesh.position.set(0, -0.1, -37)
    mesh.receiveShadow = true
    this.scene.add(mesh)
    this.physics.addStaticBox(mesh.position, new THREE.Vector3(30, 0.2, 100))
    for (let z = 10; z > -86; z -= 4) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 1.2), mat(new THREE.Color('#58615f'), 0.9))
      stripe.position.set(0, 0.01, z)
      this.scene.add(stripe)
    }
  }

  private addWalls(): void {
    for (const x of [-15, 15]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 5.4, 100), mat(WALL, 0.98))
      wall.position.set(x, 2.7, -37)
      wall.receiveShadow = true
      this.scene.add(wall)
      this.physics.addStaticBox(wall.position, new THREE.Vector3(0.5, 5.4, 100))
      for (let z = 8; z > -84; z -= 12) this.addLamp(x * 0.94, 3.75, z)
    }
    for (const z of [17, -86]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(30, 5.4, 0.5), mat(WALL, 0.98))
      wall.position.set(0, 2.7, z)
      this.scene.add(wall)
      this.physics.addStaticBox(wall.position, new THREE.Vector3(30, 5.4, 0.5))
    }
    for (const z of [-8, -35, -58]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(29, 0.25, 0.45), mat(new THREE.Color('#263139'), 0.9))
      beam.position.set(0, 5.0, z)
      this.scene.add(beam)
    }
  }

  private addRoomDetails(): void {
    const cover = [
      [-5, 8, 2.2, 1.1], [5, 2, 2.4, 1.0], [-5, -13, 2.2, 1.15], [5, -23, 2.8, 1],
      [-6, -42, 2.8, 1], [6, -52, 2.2, 1.2], [-4, -65, 2.8, 1], [5, -74, 3.1, 1],
    ]
    for (const [x, z, w, h] of cover) this.addCover(x, z, w, h)
    for (const z of [0, -28, -56, -80]) {
      const arch = new THREE.Group(); arch.position.set(0, 0, z)
      for (const x of [-9.5, 9.5]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.2, 0.75), mat(new THREE.Color('#34434a'), 0.82))
        pillar.position.set(x, 2.1, 0); pillar.castShadow = true; arch.add(pillar)
      }
      const header = new THREE.Mesh(new THREE.BoxGeometry(20, 0.55, 0.8), mat(new THREE.Color('#34434a'), 0.82))
      header.position.y = 4.1; header.castShadow = true; arch.add(header)
      this.scene.add(arch)
    }
  }

  private addCover(x: number, z: number, width: number, height: number): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, 1.1), mat(COVER, 0.88))
    mesh.position.set(x, height / 2, z); mesh.castShadow = true; mesh.receiveShadow = true
    this.scene.add(mesh)
    this.physics.addStaticBox(mesh.position, new THREE.Vector3(width, height, 1.1))
    const top = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 0.12, 1.16), mat(ORANGE, 0.75))
    top.position.set(x, height + 0.06, z); this.scene.add(top)
  }

  private addLamp(x: number, y: number, z: number): void {
    const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.65), mat(LAMP, 0.5, 1.4))
    fixture.position.set(x, y, z); this.scene.add(fixture)
    const light = new THREE.PointLight('#ffc98a', 1.15, 9, 2)
    light.position.set(x * 0.98, y - 0.1, z); this.scene.add(light); this.dynamicLights.push(light)
  }

  private addObjective(): void {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.08, 8, 28), new THREE.MeshStandardMaterial({ color: '#ff7b38', emissive: '#ff3d16', emissiveIntensity: 2.2, roughness: 0.32 }))
    ring.position.copy(this.objective); ring.rotation.x = Math.PI / 2; this.scene.add(ring)
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 2.2, 8), mat(new THREE.Color('#a83d24'), 0.48, 0.45))
    pillar.position.set(this.objective.x, 1.1, this.objective.z); this.scene.add(pillar)
  }

  private addEnemySpawns(): void {
    const values = [[-5, -7], [5, -18], [-5, -31], [5, -45], [-5, -57], [4, -68]]
    for (const [x, z] of values) this.enemySpawns.push({ position: new THREE.Vector3(x, CONFIG.player.halfHeight + CONFIG.player.radius, z), patrol: 2.4 })
  }

  private async loadBarricade(): Promise<void> {
    try {
      const gltf = await new GLTFLoader().loadAsync(MODEL_URL)
      const source = gltf.scene
      source.scale.setScalar(1.35)
      source.traverse(o => { const m = o as THREE.Mesh; m.castShadow = true; m.receiveShadow = true })
      const positions = [[-8, 7], [8, -29], [-7, -49]]
      for (const [x, z] of positions) {
        const clone = source.clone(true); clone.position.set(x, 0, z); clone.rotation.y = x > 0 ? Math.PI : 0
        this.scene.add(clone); this.barricades.push(clone)
      }
    } catch {
      // The procedural cover remains a safe local fallback when storage is unavailable in Preview.
    }
  }
}

function mat(color: THREE.Color, roughness: number, emissiveIntensity = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.12, emissive: emissiveIntensity ? color : '#000000', emissiveIntensity })
}
