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
  ['agi', 'Agilidade'],
  ['for', 'Força'],
  ['int', 'Intelecto'],
  ['pre', 'Presença'],
  ['vig', 'Vigor'],
] as const

const SKILLS: [string, (typeof ATTRS)[number][0]][] = [
  ['Acrobacia', 'agi'],
  ['Adestramento', 'pre'],
  ['Artes', 'pre'],
  ['Atletismo', 'for'],
  ['Atualidades', 'int'],
  ['Ciências', 'int'],
  ['Crime', 'agi'],
  ['Diplomacia', 'pre'],
  ['Enganação', 'pre'],
  ['Fortitude', 'vig'],
  ['Furtividade', 'agi'],
  ['Iniciativa', 'agi'],
  ['Intimidação', 'pre'],
  ['Intuição', 'pre'],
  ['Investigação', 'int'],
  ['Luta', 'for'],
  ['Medicina', 'int'],
  ['Ocultismo', 'int'],
  ['Percepção', 'pre'],
  ['Pilotagem', 'agi'],
  ['Pontaria', 'agi'],
  ['Profissão', 'int'],
  ['Reflexos', 'agi'],
  ['Religião', 'pre'],
  ['Sobrevivência', 'int'],
  ['Tática', 'int'],
  ['Tecnologia', 'int'],
  ['Vontade', 'pre'],
]

const TRAINING = [
  { label: 'Destreinado', value: 0 },
  { label: 'Treinado', value: 5 },
  { label: 'Veterano', value: 10 },
  { label: 'Expert', value: 15 },
]

/** Ordem Paranormal: one A4 page. A test rolls as many d20 as the attribute and keeps the best. */
export function ordemParanormalSheet() {
  const f: SheetField[] = [
    text('nome', 'Nome do agente', 0, 10, 10, 96, 12),
    text('origem', 'Origem', 0, 108, 10, 34, 12),
    text('classe', 'Classe', 0, 144, 10, 22, 12),
    image('retrato', 'Retrato', 0, 168, 10, 32, 32),
    number('nex', 'NEX %', 0, 10, 24, 22, 12, { default: 5 }),
    text('trilha', 'Trilha', 0, 34, 24, 54, 12),
    text('patente', 'Patente', 0, 90, 24, 52, 12),
    number('pd', 'Prestígio', 0, 144, 24, 22, 12),
  ]
  ATTRS.forEach(([key, label], i) => {
    f.push(
      attribute(key, label, 0, 10 + i * 31, 44, 29, 24, {
        roll: `{max(@${key}, 1)}d20kh1`,
        default: 1,
      }),
    )
  })
  f.push(
    resource('pv', 'Pontos de vida', 0, 10, 72, 62, 16, { seat: true }),
    resource('pe', 'Pontos de esforço', 0, 74, 72, 62, 16),
    resource('san', 'Sanidade', 0, 138, 72, 62, 16),
    number('defesa', 'Defesa', 0, 168, 44, 32, 24, { formula: '10 + @agi + @def_bonus' }),
    number('def_bonus', 'Bônus de Defesa', 0, 10, 92, 30, 12),
    text('deslocamento', 'Deslocamento', 0, 42, 92, 30, 12, { default: '9 m' }),
    text('protecao', 'Proteção', 0, 74, 92, 62, 12),
    text('resistencias', 'Resistências', 0, 138, 92, 62, 12),
    title('t_pericias', 'Perícias', 0, 10, 108, 190),
  )
  SKILLS.forEach(([label, attr], i) => {
    const key = slug(label)
    const col = i < 14 ? 0 : 1
    const x = col === 0 ? 10 : 106
    const y = 116 + (i % 14) * 7
    f.push(
      select(`tr_${key}`, '', 0, x, y, 28, 6.5, TRAINING),
      roll(
        key,
        `${label} (${attr.toUpperCase()})`,
        0,
        x + 29,
        y,
        65,
        6.5,
        `{max(@${attr}, 1)}d20kh1+{@tr_${key}}`,
      ),
    )
  })
  f.push(
    title('t_combate', 'Combate e inventário', 0, 10, 216, 190),
    list('ataques', 'Ataques (arma · teste · dano · crítico)', 0, 10, 224, 94, 34, 5),
    list('inventario', 'Inventário', 0, 106, 224, 94, 34, 5),
    longtext('rituais', 'Rituais, habilidades e poderes', 0, 10, 261, 190, 26),
  )
  return layout(f, 1)
}
