import * as THREE from 'three'
import type { Audio } from '../engine/audio'
import type { Input } from '../engine/input'
import { Physics, RAPIER } from '../engine/physics'
import type { Renderer } from '../engine/renderer'
import type { Quality } from '../engine/save'
import { FpsCamera } from './camera'
import { CONFIG } from './config'
import { Effects } from './fx'
import { Player, type PlayerEvent } from './player'
import { damage, tick, type RunState } from './rules'
import { World } from './world'

type FpsRunState = RunState & { ammo: number; reserve: number; reloading: boolean; objectiveReady: boolean }
export type Mode = 'attract' | 'playing' | 'paused' | 'ended'
export type Hint = 'move' | 'look' | 'jump' | 'dash' | 'cores'
export type Compass = { angle: number; distance: number; rise: number }
export type GameHooks = {
  popup(text: string, screen: { x: number; y: number }, kind: 'score' | 'hurt'): void
  hurt(): void
  hint(hint: Hint | null): void
  tutorialDone(): void
  end(run: RunState): void
}

type Enemy = { root: THREE.Group; body: THREE.Mesh; head: THREE.Mesh; home: THREE.Vector3; patrol: number; phase: number; health: number; alive: boolean; cooldown: number; hit: number }

export class Game {
  mode: Mode = 'attract'
  run: FpsRunState
  reducedMotion = false
  private readonly physics: Physics
  private readonly world: World
  private readonly player: Player
  private readonly cam: FpsCamera
  private readonly fx = new Effects()
  private readonly enemies: Enemy[] = []
  private readonly weapon: THREE.Group
  private readonly muzzle: THREE.Mesh
  private simTime = 0
  private time = 0
  private shotCooldown = 0
  private reloadTimer = 0
  private readonly down = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
  private readonly ray = new THREE.Raycaster()

  constructor(private readonly renderer: Renderer, private readonly input: Input, private readonly audio: Audio, private readonly hooks: GameHooks) {
    this.physics = new Physics(CONFIG.player.gravity)
    this.world = new World(this.physics, renderer.shadowMapSize)
    this.player = new Player(this.physics, this.world.spawn)
    this.cam = new FpsCamera()
    this.weapon = this.makeWeapon()
    this.cam.camera.add(this.weapon)
    this.muzzle = this.weapon.getObjectByName('muzzle') as THREE.Mesh
    for (const spawn of this.world.enemySpawns) this.enemies.push(this.makeEnemy(spawn.position, spawn.patrol))
    this.world.scene.add(this.player.root, this.player.shadowMesh, this.fx.mesh)
    this.run = this.newRun()
    this.cam.reset(this.world.spawn, 0)
  }

  get camera(): THREE.PerspectiveCamera { return this.cam.camera }

  start(_tutorial: boolean): void {
    this.clearEnemies()
    this.simTime = 0
    this.player.teleport(this.world.spawn)
    this.run = this.newRun()
    this.cam.reset(this.world.spawn, 0)
    this.mode = 'playing'
    this.input.endFrame(); this.input.takeLook(); this.hooks.hint(null)
  }

  pause(): void { if (this.mode === 'playing') this.mode = 'paused' }
  resume(): void { if (this.mode !== 'paused') return; this.mode = 'playing'; this.input.endFrame(); this.input.takeLook() }
  toTitle(): void { this.mode = 'attract'; this.hooks.hint(null) }

  setQuality(quality: Quality): void {
    this.renderer.applyQuality(quality)
    this.world.sun.shadow.map?.dispose(); this.world.sun.shadow.map = null
    this.world.sun.shadow.mapSize.set(this.renderer.shadowMapSize, this.renderer.shadowMapSize)
  }

  step(dt: number): void {
    this.simTime += dt
    const jumpPressed = this.input.consume('jump')
    const dashPressed = this.input.consume('dash')
    const firePressed = this.input.consume('fire')
    const reloadPressed = this.input.consume('reload')
    const playing = this.mode === 'playing'
    if (!playing) { this.physics.step(dt); return }

    if (reloadPressed || (firePressed && this.run.ammo <= 0)) this.startReload()
    this.shotCooldown = Math.max(0, this.shotCooldown - dt)
    this.reloadTimer = Math.max(0, this.reloadTimer - dt)
    if (this.run.reloading && this.reloadTimer <= 0) this.finishReload()
    if (firePressed && !this.run.reloading) this.shoot()

    const events: PlayerEvent[] = []
    this.player.step(dt, { moveX: this.input.move.x, moveY: this.input.move.y, sprint: this.input.held('sprint'), jumpPressed, jumpHeld: this.input.held('jump'), dashPressed }, this.cam.yaw, events)
    this.physics.step(dt)
    this.updateEnemies(dt)
    const pos = this.player.position
    for (const e of events) this.onPlayerEvent(e, pos)
    const hit = this.enemies.find(enemy => enemy.alive && enemy.hit > 0)
    if (hit) hit.hit = Math.max(0, hit.hit - dt)
    this.run = tick(this.run, dt) as FpsRunState

    if (pos.y < CONFIG.run.killY) {
      const result = damage(this.run, true)
      this.run = result.state as FpsRunState
      this.onHurt(pos)
      if (this.run.phase === 'playing') this.player.teleport(this.player.safe)
    }
    if (this.run.collected >= this.run.total && pos.distanceTo(this.world.objective) < 2.6) this.completeObjective()
    if (this.run.phase !== 'playing') {
      this.mode = 'ended'; this.hooks.hint(null)
      this.audio.play(this.run.phase === 'won' ? 'win' : 'lose')
      this.hooks.end(this.run)
    }
  }

  render(alpha: number, frameSeconds: number): void {
    this.time += frameSeconds
    this.physics.sync(alpha)
    const target = this.player.position
    if (this.mode === 'attract') {
      this.cam.camera.position.set(9, 3.4, 8)
      this.cam.camera.lookAt(0, 1.5, -18)
    } else {
      const look = this.mode === 'playing' ? this.input.takeLook() : { x: 0, y: 0 }
      const moving = Math.hypot(this.player.velocity.x, this.player.velocity.z) > 0.4
      this.cam.update(target, look, frameSeconds, false, this.reducedMotion, moving)
    }
    this.player.animate(frameSeconds, this.time, this.run.invulnerable > 0 && this.mode === 'playing', this.groundBelow(target))
    this.animateEnemies(frameSeconds)
    this.muzzle.visible = this.time < (this.muzzle.userData.until as number)
    this.animateWeapon(frameSeconds, movingState(this.player.velocity))
    this.fx.update(frameSeconds)
    this.world.update(frameSeconds, target)
    this.renderer.render(this.world.scene, this.cam.camera)
  }

  compass(): Compass | null {
    const target = this.run.collected >= this.run.total ? this.world.objective : this.enemies.find(e => e.alive)?.root.position
    if (!target) return null
    const pos = this.player.position
    const point = target instanceof THREE.Vector3 ? target : target
    const dx = point.x - pos.x, dz = point.z - pos.z
    let angle = Math.atan2(-dx, -dz) - this.cam.yaw
    angle = Math.atan2(Math.sin(angle), Math.cos(angle))
    return { angle, distance: Math.hypot(dx, dz), rise: point.y - pos.y }
  }

  project(world: THREE.Vector3): { x: number; y: number } {
    const v = world.clone().project(this.cam.camera)
    return { x: ((v.x + 1) / 2) * this.renderer.canvas.clientWidth, y: ((1 - v.y) / 2) * this.renderer.canvas.clientHeight }
  }

  private newRun(): FpsRunState {
    return { unranked: false, phase: 'playing', score: 0, lives: CONFIG.run.lives, timeLeft: CONFIG.run.seconds, elapsed: 0, collected: 0, total: this.world.enemySpawns.length, combo: 0, comboTimer: 0, invulnerable: 0, timeBonus: 0, lifeBonus: 0, ammo: 12, reserve: 72, reloading: false, objectiveReady: false }
  }

  private makeEnemy(position: THREE.Vector3, patrol: number): Enemy {
    const root = new THREE.Group(); root.position.copy(position)
    const dark = new THREE.MeshStandardMaterial({ color: '#17252b', roughness: 0.72, metalness: 0.3 })
    const red = new THREE.MeshStandardMaterial({ color: '#e44d32', emissive: '#8a160e', emissiveIntensity: 1.2, roughness: 0.5 })
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.7, 4, 8), dark); body.position.y = 0.2; body.castShadow = true
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 8), red); head.position.y = 0.9; head.castShadow = true
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.08), new THREE.MeshBasicMaterial({ color: '#ffb48a' })); visor.position.set(0, 0.92, -0.23)
    root.add(body, head, visor); this.world.scene.add(root)
    return { root, body, head, home: position.clone(), patrol, phase: Math.random() * 6.28, health: 1, alive: true, cooldown: 1 + Math.random(), hit: 0 }
  }

  private clearEnemies(): void {
    for (const e of this.enemies) { e.alive = true; e.health = 1; e.root.visible = true; e.root.position.copy(e.home); e.cooldown = 1; e.hit = 0 }
  }

  private updateEnemies(dt: number): void {
    const player = this.player.position
    for (const e of this.enemies) {
      if (!e.alive) continue
      const distance = e.root.position.distanceTo(player)
      e.root.position.x = e.home.x + Math.sin(this.simTime * 0.7 + e.phase) * e.patrol * 0.33
      e.cooldown -= dt
      if (distance < 18 && e.cooldown <= 0) {
        e.cooldown = 2.4 + Math.random() * 1.4
        const result = damage(this.run)
        if (result.hurt) { this.run = result.state as FpsRunState; this.player.knockback(e.root.position); this.onHurt(player) }
      }
    }
  }

  private animateEnemies(dt: number): void {
    for (const e of this.enemies) if (e.alive) { e.root.rotation.y = Math.atan2(this.player.position.x - e.root.position.x, this.player.position.z - e.root.position.z); e.root.position.y = e.home.y + Math.sin(this.time * 2 + e.phase) * 0.025 * dt * 60 }
  }

  private shoot(): void {
    if (this.shotCooldown > 0 || this.run.ammo <= 0) return
    this.shotCooldown = 0.16; this.run.ammo -= 1; this.audio.play('dash')
    this.muzzle.userData.until = this.time + 0.055
    this.cam.addShake(0.12)
    this.ray.setFromCamera(new THREE.Vector2(0, 0), this.cam.camera)
    let best: Enemy | undefined; let bestDistance = Infinity
    for (const e of this.enemies) {
      if (!e.alive) continue
      const center = e.root.position.clone().add(new THREE.Vector3(0, 0.55, 0))
      const to = center.clone().sub(this.cam.camera.position); const along = to.dot(this.ray.ray.direction)
      if (along < 0 || along > 42) continue
      const closest = this.cam.camera.position.clone().addScaledVector(this.ray.ray.direction, along)
      if (closest.distanceTo(center) < 0.78 && along < bestDistance) { best = e; bestDistance = along }
    }
    if (!best) return
    best.health -= 1; best.hit = 0.18
    if (best.health <= 0) {
      best.alive = false; best.root.visible = false
      const combo = Math.min(CONFIG.score.comboMax, this.run.comboTimer > 0 ? this.run.combo + 1 : 1)
      const points = CONFIG.score.core * combo
      this.run = { ...this.run, score: this.run.score + points, collected: this.run.collected + 1, combo, comboTimer: CONFIG.score.comboWindow }
      this.audio.play('pickup'); this.fx.burst(best.root.position.clone().setY(1), '#ff623e', 20, 5)
      this.hooks.popup(`+${points}`, this.project(best.root.position), 'score')
    }
  }

  private startReload(): void { if (this.run.reloading || this.run.ammo >= 12 || this.run.reserve <= 0) return; this.run.reloading = true; this.reloadTimer = 1.15 }
  private finishReload(): void { const take = Math.min(12 - this.run.ammo, this.run.reserve); this.run = { ...this.run, ammo: this.run.ammo + take, reserve: this.run.reserve - take, reloading: false } }

  private completeObjective(): void {
    const timeBonus = Math.ceil(this.run.timeLeft) * CONFIG.score.timeBonus
    const lifeBonus = this.run.lives * CONFIG.score.lifeBonus
    this.run = { ...this.run, phase: 'won', objectiveReady: true, timeBonus, lifeBonus, score: this.run.score + timeBonus + lifeBonus }
    this.fx.burst(this.world.objective, '#ff8a51', 55, 8)
  }

  private onPlayerEvent(e: PlayerEvent, pos: THREE.Vector3): void {
    if (e.type === 'jump') this.audio.play('jump')
    else if (e.type === 'land') this.audio.play('land')
    else if (e.type === 'dash') { this.audio.play('dash'); this.fx.burst(pos, '#ff713e', 10, 3) }
  }
  private onHurt(pos: THREE.Vector3): void { this.audio.play('hurt'); this.cam.addShake(0.8); this.fx.burst(pos, '#ff4d42', 20, 5); this.hooks.hurt(); this.hooks.popup('-1', this.project(pos.clone().setY(pos.y + 1)), 'hurt') }
  private groundBelow(p: THREE.Vector3): number | null { this.down.origin = { x: p.x, y: p.y, z: p.z }; const hit = this.physics.world.castRay(this.down, 10, true, undefined, undefined, this.player.collider); return hit ? p.y - hit.timeOfImpact : null }

  private makeWeapon(): THREE.Group {
    const group = new THREE.Group(); group.position.set(0.23, -0.22, -0.46)
    const metal = new THREE.MeshStandardMaterial({ color: '#3d474b', roughness: 0.38, metalness: 0.72 })
    const orange = new THREE.MeshStandardMaterial({ color: '#d9572b', emissive: '#5a160d', emissiveIntensity: 0.5, roughness: 0.44 })
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.72), metal); receiver.position.z = -0.2
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.55, 8), metal); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.01, -0.78)
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.14), orange); grip.position.set(0, -0.22, -0.1); grip.rotation.x = -0.22
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffb05c', transparent: true, opacity: 0.92 })); muzzle.name = 'muzzle'; muzzle.position.set(0, 0.01, -1.06); muzzle.visible = false
    group.add(receiver, barrel, grip, muzzle)
    return group
  }

  private animateWeapon(dt: number, moving: boolean): void {
    const targetX = moving ? Math.sin(this.time * 9) * 0.018 : 0
    const targetY = moving ? Math.abs(Math.cos(this.time * 9)) * 0.014 : 0
    this.weapon.position.x = THREE.MathUtils.damp(this.weapon.position.x, 0.23 + targetX, 12, dt)
    this.weapon.position.y = THREE.MathUtils.damp(this.weapon.position.y, -0.22 - targetY, 12, dt)
  }
}

function movingState(v: THREE.Vector3): boolean { return Math.hypot(v.x, v.z) > 0.4 }
