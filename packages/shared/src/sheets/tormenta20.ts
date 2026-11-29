import type { SheetField } from '../sheet'
import {
  attribute,
  checkboxes,
  image,
  layout,
  list,
  longtext,
  number,
  resource,
  roll,
  slug,
  text,
  title,
} from './kit'

const ATTRS = [
  ['for', 'Força'],
  ['des', 'Destreza'],
  ['con', 'Constituição'],
  ['int', 'Inteligência'],
  ['sab', 'Sabedoria'],
  ['car', 'Carisma'],
] as const

const SKILLS: [string, (typeof ATTRS)[number][0]][] = [
  ['Acrobacia', 'des'],
  ['Adestramento', 'car'],
  ['Atletismo', 'for'],
  ['Atuação', 'car'],
  ['Cavalgar', 'des'],
  ['Conhecimento', 'int'],
  ['Cura', 'sab'],
  ['Diplomacia', 'car'],
  ['Enganação', 'car'],
  ['Fortitude', 'con'],
  ['Furtividade', 'des'],
  ['Guerra', 'int'],
  ['Iniciativa', 'des'],
  ['Intimidação', 'car'],
  ['Intuição', 'sab'],
  ['Investigação', 'int'],
  ['Jogatina', 'car'],
  ['Ladinagem', 'des'],
  ['Luta', 'for'],
  ['Misticismo', 'int'],
  ['Nobreza', 'int'],
  ['Ofício', 'int'],
  ['Percepção', 'sab'],
  ['Pilotagem', 'des'],
  ['Pontaria', 'des'],
  ['Reflexos', 'des'],
  ['Religião', 'sab'],
  ['Sobrevivência', 'sab'],
  ['Vontade', 'sab'],
]

/** Training bonus: +2 up to level 6, +4 up to 14, +6 from 15. */
const TRAINED = '(2 + 2 * floor((@nivel + 1) / 8))'

/** Tormenta20: two A4 pages. A skill is half the level + attribute + training. */
export function tormenta20Sheet() {
  const f: SheetField[] = [
    text('nome', 'Nome do personagem', 0, 10, 10, 96, 12),
    text('raca', 'Raça', 0, 108, 10, 34, 12),
    text('classe', 'Classe', 0, 144, 10, 22, 12),
    image('retrato', 'Retrato', 0, 168, 10, 32, 32),
    number('nivel', 'Nível', 0, 10, 24, 20, 12, { default: 1 }),
    text('origem', 'Origem', 0, 32, 24, 56, 12),
    text('divindade', 'Divindade', 0, 90, 24, 76, 12),
  ]
  ATTRS.forEach(([key, label], i) => {
    f.push(
      attribute(key, label, 0, 10 + i * 26, 44, 24, 26, {
        mod: `mod(@${key})`,
        roll: `1d20+{@${key}_mod + floor(@nivel / 2)}`,
        default: 10,
      }),
    )
  })
  f.push(
    number('defesa', 'Defesa', 0, 168, 44, 32, 26, { formula: '10 + @des_mod + @def_bonus' }),
    resource('pv', 'Pontos de vida', 0, 10, 74, 94, 16, { seat: true }),
    resource('pm', 'Pontos de mana', 0, 106, 74, 94, 16),
    number('def_bonus', 'Armadura + escudo', 0, 10, 94, 40, 12),
    text('deslocamento', 'Deslocamento', 0, 52, 94, 40, 12, { default: '9 m' }),
    text('tamanho', 'Tamanho', 0, 94, 94, 40, 12, { default: 'Médio' }),
    title('t_pericias', 'Perícias (☐ treinada)', 0, 10, 110, 190),
  )
  SKILLS.forEach(([label, attr], i) => {
    const key = slug(label)
    const col = i < 15 ? 0 : 1
    const x = col === 0 ? 10 : 106
    const y = 118 + (i % 15) * 7
    f.push(
      checkboxes(`t_${key}`, '', 0, x, y, 6, 6.5, 1),
      roll(
        key,
        `${label} (${attr.toUpperCase()})`,
        0,
        x + 7,
        y,
        87,
        6.5,
        `1d20+{floor(@nivel / 2) + @${attr}_mod + @t_${key} * ${TRAINED}}`,
      ),
    )
  })
  f.push(
    title('t_ataques', 'Ataques', 0, 10, 226, 190),
    list('ataques', 'Ataque · teste · dano · crítico', 0, 10, 234, 190, 53, 7),
    longtext('habilidades', 'Habilidades de raça, origem e classe', 1, 10, 10, 94, 135),
    longtext('magias', 'Magias', 1, 106, 10, 94, 135),
    longtext('inventario', 'Inventário e dinheiro', 1, 10, 150, 94, 137),
    longtext('historia', 'História e anotações', 1, 106, 150, 94, 137),
  )
  return layout(f, 2)
}
