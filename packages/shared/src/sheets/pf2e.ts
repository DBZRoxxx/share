import type { SheetField } from '../sheet'
import {
  attribute,
  image,
  layout,
  list,
  longtext,
  number,
  resource,
  roll,
  select,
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
  ['Arcanismo', 'int'],
  ['Atletismo', 'for'],
  ['Diplomacia', 'car'],
  ['Dissimulação', 'car'],
  ['Furtividade', 'des'],
  ['Intimidação', 'car'],
  ['Ladroagem', 'des'],
  ['Manufatura', 'int'],
  ['Medicina', 'sab'],
  ['Natureza', 'sab'],
  ['Ocultismo', 'int'],
  ['Performance', 'car'],
  ['Religião', 'sab'],
  ['Sociedade', 'int'],
  ['Sobrevivência', 'sab'],
]

const RANKS = [
  { label: 'Sem treino', value: 0 },
  { label: 'Treinado', value: 2 },
  { label: 'Especialista', value: 4 },
  { label: 'Mestre', value: 6 },
  { label: 'Lendário', value: 8 },
]

/** Proficiency bonus of a rank select: trained or better adds the level. */
const prof = (rank: string) => `(min(@${rank}, 1) * @nivel + @${rank})`

/** Pathfinder 2e: two A4 pages. Attributes are modifiers; proficiency adds the level. */
export function pf2eSheet() {
  const f: SheetField[] = [
    text('nome', 'Nome do personagem', 0, 10, 10, 96, 12),
    text('ancestralidade', 'Ancestralidade', 0, 108, 10, 58, 12),
    image('retrato', 'Retrato', 0, 168, 10, 32, 32),
    number('nivel', 'Nível', 0, 10, 24, 20, 12, { default: 1 }),
    text('classe', 'Classe', 0, 32, 24, 66, 12),
    text('antecedente', 'Antecedente', 0, 100, 24, 66, 12),
  ]
  ATTRS.forEach(([key, label], i) => {
    f.push(
      attribute(key, label, 0, 10 + i * 26, 44, 24, 22, { roll: `1d20+{@${key}}`, default: 0 }),
    )
  })
  f.push(
    number('ca', 'CA', 0, 168, 44, 32, 22, { formula: `10 + @des + @ca_item + ${prof('pr_ca')}` }),
    select('pr_ca', 'Proficiência em armadura', 0, 10, 70, 44, 12, RANKS),
    number('ca_item', 'Bônus da armadura', 0, 56, 70, 30, 12),
    resource('pv', 'Pontos de vida', 0, 88, 70, 112, 16, { seat: true }),
    title('t_salv', 'Salvaguardas e Percepção', 0, 10, 92, 190),
  )
  const saves: [string, string, string][] = [
    ['fortitude', 'Fortitude', 'con'],
    ['reflexos', 'Reflexos', 'des'],
    ['vontade', 'Vontade', 'sab'],
    ['percepcao', 'Percepção', 'sab'],
  ]
  saves.forEach(([key, label, attr], i) => {
    const x = 10 + i * 48
    f.push(
      select(`pr_${key}`, '', 0, x, 100, 46, 7, RANKS),
      roll(
        key,
        `${label} (${attr.toUpperCase()})`,
        0,
        x,
        108,
        46,
        8,
        `1d20+{@${attr} + ${prof(`pr_${key}`)}}`,
      ),
    )
  })
  f.push(title('t_pericias', 'Perícias', 0, 10, 122, 190))
  SKILLS.forEach(([label, attr], i) => {
    const key = slug(label)
    const col = i < 8 ? 0 : 1
    const x = col === 0 ? 10 : 106
    const y = 130 + (i % 8) * 8
    f.push(
      select(`pr_${key}`, '', 0, x, y, 32, 7, RANKS),
      roll(
        key,
        `${label} (${attr.toUpperCase()})`,
        0,
        x + 33,
        y,
        61,
        7,
        `1d20+{@${attr} + ${prof(`pr_${key}`)}}`,
      ),
    )
  })
  f.push(
    title('t_golpes', 'Golpes', 0, 10, 198, 190),
    list('golpes', 'Golpe · ataque · dano · traços', 0, 10, 206, 190, 40, 6),
    longtext('idiomas', 'Idiomas e outras proficiências', 0, 10, 250, 190, 37),
    longtext('talentos', 'Talentos e habilidades', 1, 10, 10, 94, 135),
    longtext('magias', 'Magias', 1, 106, 10, 94, 135),
    longtext('inventario', 'Inventário e moedas', 1, 10, 150, 94, 137),
    longtext('historia', 'História e anotações', 1, 106, 150, 94, 137),
  )
  return layout(f, 2)
}
