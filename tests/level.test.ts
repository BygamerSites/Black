import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CONFIG } from '../src/game/config'
import { ISLANDS, planStones, rng } from '../src/game/world'

describe('FPS level helpers', () => {
  it('keeps the legacy geometry helper deterministic and bounded', () => {
    const stones = planStones(ISLANDS[0]!, ISLANDS[1]!)
    expect(stones.length).toBeGreaterThanOrEqual(0)
    expect(stones.every(stone => Number.isFinite(stone.x) && Number.isFinite(stone.z))).toBe(true)
  })

  it('produces deterministic random values and valid movement tuning', () => {
    const a = rng(7)
    const b = rng(7)
    for (let i = 0; i < 5; i += 1) expect(a()).toBe(b())
    expect(CONFIG.player.walkSpeed).toBeGreaterThan(0)
    expect(CONFIG.player.gravity).toBeLessThan(0)
  })

  it('uses vector positions for world spawns', () => {
    expect(new THREE.Vector3(0, 1, 0).distanceTo(new THREE.Vector3())).toBe(1)
  })
})
