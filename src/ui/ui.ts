import type { Audio } from '../engine/audio'
import type { I18n } from '../engine/i18n'
import type { Input } from '../engine/input'
import { type Quality, type SaveData, type SaveStore } from '../engine/save'
import { CONFIG } from '../game/config'
import type { Compass, Hint } from '../game/game'
import type { RunState } from '../game/rules'

export type Screen = 'boot' | 'title' | 'hud' | 'pause' | 'settings' | 'leaderboard' | 'results'
export type UiActions = { play(): void; pause(): void; resume(): void; restart(): void; quit(): void; settings(patch: Partial<SaveData>): void }

export class Ui {
  screen: Screen = 'boot'
  private readonly root: HTMLElement
  private stack: Screen[] = []
  private lastMethod = ''

  constructor(private readonly i18n: I18n, private readonly save: SaveStore, private readonly audio: Audio, private readonly input: Input, private readonly actions: UiActions) {
    this.root = document.getElementById('ui')!
    this.root.innerHTML = this.template()
    this.root.addEventListener('click', e => this.onClick(e))
    this.root.addEventListener('input', e => this.onInput(e))
    window.addEventListener('keydown', e => this.onKey(e))
    i18n.onChange(() => this.translate()); this.translate(); this.refreshSettings()
  }

  show(screen: Screen): void { this.stack = []; this.setScreen(screen) }
  push(screen: Screen): void { this.stack.push(this.screen); this.setScreen(screen) }
  back(): void { const prev = this.stack.pop(); if (prev) this.setScreen(prev); else if (this.screen === 'pause') this.actions.resume() }
  private setScreen(screen: Screen): void { this.screen = screen; for (const el of this.root.querySelectorAll<HTMLElement>('[data-screen]')) { const active = el.dataset.screen === screen || (el.dataset.screen === 'hud' && ['pause', 'results'].includes(screen)); el.classList.toggle('is-active', active); el.setAttribute('aria-hidden', String(!active)) }; this.root.dataset.activeScreen = screen; requestAnimationFrame(() => (this.root.querySelector<HTMLElement>(`[data-screen="${screen}"] [data-nav]`) as HTMLElement | null)?.focus?.()) }
  setBootProgress(progress: number): void { const bar = this.root.querySelector<HTMLElement>('.boot-bar i'); if (bar) bar.style.transform = `scaleX(${Math.max(0.04, Math.min(1, progress))})` }

  updateHud(run: RunState, compass: Compass | null): void {
    this.set('.hud-score', `${run.score.toLocaleString(this.i18n.locale)}`)
    this.set('.hud-kills', `${run.collected}<small>/${run.total}</small>`)
    this.set('.hud-clock', this.clock(run.timeLeft))
    const fps = run as RunState & { ammo?: number; reserve?: number; reloading?: boolean }
    this.set('.hud-ammo', fps.reloading ? 'RECARREGANDO' : `${fps.ammo ?? 0}<small> / ${fps.reserve ?? 0}</small>`)
    this.set('.hud-objective', run.collected >= run.total ? 'OBJETIVO: EXTRAIR' : `ALVOS: ${run.total - run.collected}`)
    const compassEl = this.root.querySelector<HTMLElement>('.hud-compass')!; compassEl.classList.toggle('is-hidden', !compass)
    if (compass) { const arrow = this.root.querySelector<HTMLElement>('.hud-compass-arrow')!; arrow.style.transform = `rotate(${-compass.angle}rad)`; this.set('.hud-distance', `${Math.round(compass.distance)} m`) }
    const low = run.timeLeft < 30; this.root.querySelector('.hud-clock')?.classList.toggle('is-low', low)
    const cells = this.root.querySelector<HTMLElement>('.hud-cells')!; cells.innerHTML = '●'.repeat(run.lives) + '○'.repeat(Math.max(0, CONFIG.run.lives - run.lives))
  }
  popup(text: string, at: { x: number; y: number }, kind: 'score' | 'hurt'): void { const el = document.createElement('div'); el.className = `popup popup-${kind}`; el.textContent = text; el.style.left = `${at.x}px`; el.style.top = `${at.y}px`; this.root.querySelector('.popups')?.append(el); el.addEventListener('animationend', () => el.remove()) }
  hurt(): void { const el = this.root.querySelector('.hurt-vignette'); el?.classList.remove('flash'); void (el as HTMLElement)?.offsetWidth; el?.classList.add('flash') }
  hint(hint: Hint | null): void { const el = this.root.querySelector<HTMLElement>('.hint'); if (!el) return; el.textContent = hint ? ({ move: 'WASD para mover', look: 'Mouse para olhar', jump: 'Espaço para pular', dash: 'F ou clique para avançar', cores: 'Elimine todos os alvos e alcance a extração' }[hint]) : ''; el.classList.toggle('is-active', Boolean(hint)) }
  showResults(run: RunState): void { this.root.querySelector('.results-title')!.textContent = run.phase === 'won' ? 'MISSÃO CONCLUÍDA' : 'MISSÃO ABORTADA'; this.set('.r-kills', `${run.collected} / ${run.total}`); this.set('.r-time', this.clock(run.elapsed)); this.set('.r-total', run.score.toLocaleString(this.i18n.locale)); this.show('results') }
  refreshSettings(): void { const d = this.save.data; const set = (name: string, value: string) => { const el = this.root.querySelector<HTMLInputElement>(`[name="${name}"]`); if (el) el.value = value }; set('sensitivity', String(d.sensitivity)); set('quality', d.quality); this.translate() }
  frame(_frameSeconds: number): void { if (this.input.method !== this.lastMethod) { this.lastMethod = this.input.method; this.renderPrompts() } }

  private onClick(e: MouseEvent): void {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action], .seg button'); if (!target) return
    this.audio.unlock(); const action = target.dataset.action
    if (target.matches('.seg button')) { const key = target.parentElement?.dataset.setting; if (key === 'quality') this.actions.settings({ quality: target.dataset.value as Quality }); return }
    if (action === 'play') this.actions.play(); else if (action === 'pause') this.actions.pause(); else if (action === 'resume') this.actions.resume(); else if (action === 'restart' || action === 'retry') this.actions.restart(); else if (action === 'quit' || action === 'title') this.actions.quit(); else if (action === 'settings') this.push('settings'); else if (action === 'back') this.back()
  }
  private onInput(e: Event): void { const el = e.target as HTMLInputElement; if (el.name === 'sensitivity') this.actions.settings({ sensitivity: Number(el.value) }) }
  private onKey(e: KeyboardEvent): void { if (e.code === 'Escape' && this.screen !== 'hud' && this.screen !== 'boot' && this.screen !== 'title') { e.preventDefault(); this.back() } }
  private translate(): void { for (const el of this.root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = this.i18n.t(el.dataset.i18n!); document.title = this.i18n.t('game.title'); this.renderPrompts() }
  private renderPrompts(): void { for (const el of this.root.querySelectorAll('.prompts')) el.textContent = this.input.method === 'touch' ? 'Toque e arraste para jogar' : 'WASD mover  •  Mouse olhar  •  Clique atirar  •  R recarregar  •  Esc pausar' }
  private set(selector: string, value: string): void { const el = this.root.querySelector<HTMLElement>(selector); if (el) el.innerHTML = value }
  private clock(seconds: number): string { const total = Math.max(0, Math.ceil(seconds)); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}` }

  private template(): string { return `
<section class="screen screen-boot is-active" data-screen="boot"><div class="boot-logo" data-i18n="game.title"></div><div class="boot-bar"><i></i></div><div class="boot-label" data-i18n="boot.loading"></div></section>
<section class="screen screen-title" data-screen="title"><div class="title-block"><div class="eyebrow">OPERAÇÃO BLACK</div><h1 class="logo-text" data-i18n="game.title"></h1><p class="tagline" data-i18n="game.tagline"></p><nav class="menu"><button data-nav class="btn btn-primary" data-action="play" data-i18n="menu.play"></button><button data-nav class="btn" data-action="settings" data-i18n="menu.settings"></button></nav></div><footer class="bottom-bar"><div class="prompts"></div><small>BLACK WEB • versão single-player</small></footer></section>
<section class="screen screen-hud" data-screen="hud"><div class="hurt-vignette"></div><div class="popups"></div><div class="hud-top-left"><div class="hud-label">ALVOS</div><div class="hud-kills">0<small>/0</small></div><div class="hud-label score-label">PONTOS</div><div class="hud-score">0</div></div><div class="hud-top-center"><div class="hud-objective">ALVOS: 0</div><div class="hud-compass"><span class="hud-compass-arrow">▲</span><b class="hud-distance">0 m</b></div></div><div class="hud-top-right"><div class="hud-clock">3:00</div><div class="hud-cells">●●●</div><button class="hud-pause" data-action="pause" aria-label="Pausar">Ⅱ</button></div><div class="crosshair"><i></i><i></i><i></i><i></i></div><div class="hud-bottom-right"><span class="hud-ammo">12<small> / 72</small></span><span class="hud-weapon">CARABINA 01</span></div><div class="banner"></div><div class="hint"></div><div class="touch"><div class="touch-stick"><i></i></div><button class="touch-btn touch-dash" data-touch="dash">AVANÇAR</button><button class="touch-btn touch-jump" data-touch="fire">ATIRAR</button></div></section>
<section class="screen screen-pause screen-modal" data-screen="pause"><div class="modal"><div class="eyebrow">BLACK WEB</div><h2 class="modal-title">PAUSADO</h2><nav class="menu"><button data-nav class="btn btn-primary" data-action="resume">CONTINUAR</button><button data-nav class="btn" data-action="restart">REINICIAR</button><button data-nav class="btn" data-action="settings">CONFIGURAÇÕES</button><button data-nav class="btn" data-action="quit">SAIR</button></nav></div><footer class="bottom-bar"><div class="prompts"></div></footer></section>
<section class="screen screen-settings screen-modal" data-screen="settings"><div class="modal"><h2 class="modal-title">CONFIGURAÇÕES</h2><label class="setting">Sensibilidade <input data-nav name="sensitivity" type="range" min="0.2" max="3" step="0.1"></label><div class="setting">Qualidade <div class="seg" data-setting="quality"><button data-nav data-value="low">BAIXA</button><button data-nav data-value="medium">MÉDIA</button><button data-nav data-value="high">ALTA</button></div></div><nav class="menu"><button data-nav class="btn" data-action="back">VOLTAR</button></nav></div></section>
<section class="screen screen-results screen-modal" data-screen="results"><div class="modal"><div class="eyebrow">RELATÓRIO DE CAMPO</div><h2 class="results-title modal-title"></h2><dl class="results-table"><div><dt>ALVOS</dt><dd class="r-kills"></dd></div><div><dt>TEMPO</dt><dd class="r-time"></dd></div><div><dt>PONTUAÇÃO</dt><dd class="r-total"></dd></div></dl><nav class="menu"><button data-nav class="btn btn-primary" data-action="retry">TENTAR NOVAMENTE</button><button data-nav class="btn" data-action="title">MENU PRINCIPAL</button></nav></div></section>` }
}
