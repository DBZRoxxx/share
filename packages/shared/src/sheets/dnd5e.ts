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
  ['Adestrar Animais', 'sab'],
  ['Arcanismo', 'int'],
  ['Atletismo', 'for'],
  ['Atuação', 'car'],
  ['Enganação', 'car'],
  ['Furtividade', 'des'],
  ['História', 'int'],
  ['Intimidação', 'car'],
  ['Intuição', 'sab'],
  ['Investigação', 'int'],
  ['Medicina', 'sab'],
  ['Natureza', 'int'],
  ['Percepção', 'sab'],
  ['Persuasão', 'car'],
  ['Prestidigitação', 'des'],
  ['Religião', 'int'],
  ['Sobrevivência', 'sab'],
]

const ROW = 6.5

/** D&D 5e (SRD 5.2): two A4 pages. */
export function dnd5eSheet() {
  const f: SheetField[] = [
    text('nome', 'Nome do personagem', 0, 10, 10, 90, 12),
    text('classe', 'Classe', 0, 102, 10, 40, 12),
    number('nivel', 'Nível', 0, 144, 10, 20, 12, { default: 1 }),
    image('retrato', 'Retrato', 0, 168, 10, 32, 32),
    text('raca', 'Espécie', 0, 10, 24, 44, 12),
    text('antecedente', 'Antecedente', 0, 56, 24, 44, 12),
    text('alinhamento', 'Alinhamento', 0, 102, 24, 40, 12),
    number('xp', 'XP', 0, 144, 24, 20, 12),
  ]

  ATTRS.forEach(([key, label], i) => {
    f.push(
      attribute(key, label, 0, 10, 46 + i * 30, 30, 27, {
        mod: `mod(@${key})`,
        roll: `1d20+{@${key}_mod}`,
        default: 10,
      }),
    )
  })

  f.push(
    number('prof', 'Proficiência', 0, 44, 46, 28, 14, { formula: '2 + floor((@nivel - 1) / 4)' }),
    checkboxes('inspiracao', 'Inspiração', 0, 76, 46, 28, 14, 1),
    title('t_salvaguardas', 'Salvaguardas', 0, 44, 64, 60),
  )
  ATTRS.forEach(([key, label], i) => {
    const y = 72 + i * ROW
    f.push(
      checkboxes(`t_salv_${key}`, '', 0, 44, y, 6, 6, 1),
      roll(`salv_${key}`, label, 0, 51, y, 53, 6, `1d20+{@${key}_mod + @t_salv_${key} * @prof}`),
    )
  })

  f.push(title('t_pericias', 'Perícias', 0, 44, 114, 60))
  SKILLS.forEach(([label, attr], i) => {
    const key = slug(label)
    const y = 122 + i * ROW
    f.push(
      checkboxes(`t_${key}`, '', 0, 44, y, 6, 6, 1),
      roll(
        key,
        `${label} (${attr.toUpperCase()})`,
        0,
        51,
        y,
        53,
        6,
        `1d20+{@${attr}_mod + @t_${key} * @prof}`,
      ),
    )
  })

  f.push(
    number('ca', 'CA', 0, 108, 46, 28, 14, { default: 10 }),
    roll('iniciativa', 'Iniciativa', 0, 140, 46, 28, 14, '1d20+{@des_mod}'),
    text('deslocamento', 'Deslocamento', 0, 172, 46, 28, 14, { default: '9 m' }),
    resource('pv', 'Pontos de vida', 0, 108, 64, 92, 18, { seat: true }),
    number('pv_temp', 'PV temporários', 0, 108, 86, 28, 13),
    text('dados_vida', 'Dados de vida', 0, 140, 86, 60, 13),
    checkboxes('morte_sucesso', 'Morte: sucessos', 0, 108, 103, 44, 9, 3),
    checkboxes('morte_falha', 'Morte: falhas', 0, 156, 103, 44, 9, 3),
    title('t_ataques', 'Ataques e magias', 0, 108, 116, 92),
    list('ataques', 'Ataques (nome · bônus · dano)', 0, 108, 124, 92, 50, 6),
    longtext('equipamento', 'Equipamento', 0, 108, 178, 92, 61),
    number('percepcao_passiva', 'Percepção passiva', 0, 10, 246, 30, 14, {
      formula: '10 + @sab_mod + @t_percepcao * @prof',
    }),
    longtext('idiomas', 'Idiomas e outras proficiências', 0, 44, 246, 156, 41),

    longtext('caracteristicas', 'Características e talentos', 1, 10, 10, 94, 135),
    number('cd_magia', 'CD de magia', 1, 106, 10, 30, 14),
    number('ataque_magia', 'Ataque mágico', 1, 138, 10, 30, 14),
    text('atributo_magia', 'Atributo de conjuração', 1, 170, 10, 30, 14),
    longtext('magias', 'Magias e espaços', 1, 106, 28, 94, 117),
    longtext('personalidade', 'História e personalidade', 1, 10, 150, 190, 137),
  )
  return layout(f, 2)
}
