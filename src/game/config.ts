/**
 * Parâmetros centrais do FPS. O painel Tweak lê estes mesmos valores em desenvolvimento.
 */
export const DEFAULT_CONFIG = {
  run: {
    seconds: 180,
    lives: 3,
    invulnerable: 1.2,
    killY: -12,
  },
  score: {
    core: 250,
    comboWindow: 3.5,
    comboMax: 5,
    timeBonus: 25,
    lifeBonus: 500,
  },
  player: {
    radius: 0.36,
    halfHeight: 0.54,
    walkSpeed: 5.2,
    sprintSpeed: 8.4,
    acceleration: 48,
    airControl: 0.65,
    jumpSpeed: 6.5,
    gravity: -22,
    lowJumpGravity: -36,
    maxFall: -28,
    coyoteTime: 0.12,
    jumpBuffer: 0.14,
    dashSpeed: 14,
    dashTime: 0.12,
    dashCooldown: 0.9,
    turnSpeed: 14,
  },
  camera: {
    distance: 0,
    height: 1.02,
    minPitch: -1.32,
    maxPitch: 1.2,
    follow: 18,
    fov: 74,
  },
  drones: {
    speed: 1.5,
    radius: 0.55,
    rageSpeed: 2.2,
    rageAt: 45,
  },
} as const

type MutableConfig<T> = { -readonly [K in keyof T]: T[K] extends number ? number : T[K] extends object ? MutableConfig<T[K]> : T[K] }
export const CONFIG: MutableConfig<typeof DEFAULT_CONFIG> = structuredClone(DEFAULT_CONFIG)
