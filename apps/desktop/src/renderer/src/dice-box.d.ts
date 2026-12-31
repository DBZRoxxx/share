/** The parts of @3d-dice/dice-box-threejs (no types of its own) that Tavernly uses. */
declare module '@3d-dice/dice-box-threejs' {
  export interface DiceBoxColorset {
    name: string
    foreground: string
    background: string
    outline: string
    texture: string
    material: 'none' | 'metal' | 'wood' | 'glass' | 'plastic'
  }

  export interface DiceBoxConfig {
    assetPath?: string
    sounds?: boolean
    volume?: number
    shadows?: boolean
    theme_surface?: string
    theme_customColorset?: DiceBoxColorset | null
    theme_material?: DiceBoxColorset['material']
    gravity_multiplier?: number
    light_intensity?: number
    baseScale?: number
    strength?: number
  }

  export default class DiceBox {
    constructor(selector: string, config?: DiceBoxConfig)
    sounds: boolean
    volume: number
    initialize(): Promise<void>
    loadSounds(): Promise<void>
    /** Changes the color of the next dice. */
    updateConfig(config: { theme_customColorset: DiceBoxColorset }): Promise<void>
    /** `2d20+1d6@14,3,5`: the dice land on these values, in order. */
    roll(notation: string): Promise<unknown>
    clearDice(): void
  }
}
