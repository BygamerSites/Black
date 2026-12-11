import * as THREE from 'three'
import { CONFIG } from './config'

const C = CONFIG.camera

/** Preserve horizontal visibility on portrait viewports. */
export function effectiveFov(baseFov: number, aspect: number): number {
  if (!(aspect > 0) || aspect >= 1) return baseFov
  const vertical = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov * 0.5)) / aspect))
  const ceiling = baseFov >= 100 ? baseFov : baseFov + (100 - baseFov) * 0.8
  return Math.max(baseFov, Math.min(vertical, ceiling))
}

export class FpsCamera {
  readonly camera = new THREE.PerspectiveCamera(C.fov, 1, 0.05, 160)
  yaw = 0
  pitch = 0
  private shake = 0
  private bob = 0
  private readonly legacyFollow: boolean

  constructor(_physics?: unknown, _collider?: unknown) {
    this.legacyFollow = _physics !== undefined || _collider !== undefined
  }

  addShake(amount: number): void {
    this.shake = Math.min(1, this.shake + amount)
  }

  reset(target: THREE.Vector3, yaw = this.yaw): void {
    this.yaw = yaw
    this.pitch = 0
    this.bob = 0
    this.shake = 0
    this.update(target, { x: 0, y: 0 }, 0, true, false)
  }

  update(target: THREE.Vector3, look: { x: number; y: number }, frameSeconds: number, snap = false, reducedMotion = false, walking = false): void {
    const targetFov = effectiveFov(C.fov, this.camera.aspect)
    if (Math.abs(this.camera.fov - targetFov) > 1e-3) {
      this.camera.fov = targetFov
      this.camera.updateProjectionMatrix()
    }
    this.yaw -= look.x
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.y, C.minPitch, C.maxPitch)
    if (!snap) this.bob += frameSeconds * (walking ? 9 : 2)
    const stride = walking && !reducedMotion ? Math.sin(this.bob) * 0.026 : 0
    const sway = walking && !reducedMotion ? Math.cos(this.bob * 0.5) * 0.018 : 0
    if (this.legacyFollow) {
      const distance = Math.max(0, C.distance)
      this.camera.position.set(target.x, target.y + C.height * 0.45, target.z + distance)
      this.camera.lookAt(target)
    } else {
      this.camera.position.set(target.x + sway, target.y + C.height + stride, target.z)
      const forward = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch))
      this.camera.lookAt(this.camera.position.clone().add(forward))
    }
    if (this.shake > 0 && !reducedMotion) {
      const s = this.shake * this.shake * 0.035
      this.camera.position.add(new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s))
    }
    this.shake = Math.max(0, this.shake - frameSeconds * 3.6)
  }
}

// Compatibility alias for untouched starter imports.
export { FpsCamera as FollowCamera }
