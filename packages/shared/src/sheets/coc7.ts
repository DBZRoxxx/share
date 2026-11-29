import type { SheetField } from '../sheet'
import { image, layout, list, longtext, number, resource, roll, slug, text, title } from './kit'

const CHARS = [
  ['for', 'Força'],
  ['con', 'Constituição'],
  ['tam', 'Tamanho'],
  ['des', 'Destreza'],
  ['apa', 'Aparência'],
  ['int', 'Inteligência'],
  ['pod', 'Poder'],
  ['edu', 'Educação'],
] as const

/** Skill and its base %. */
const SKILLS: [string, number][] = [
  ['Antropologia', 1],
  ['Arqueologia', 1],
  ['Arremessar', 20],
  ['Avaliação', 5],
  ['Charme', 15],
  ['Chaveiro', 1],
  ['Ciência', 1],
  ['Consertos Elétricos', 10],
  ['Consertos Mecânicos', 10],
  ['Contabilidade', 5],
  ['Direito', 5],
  ['Disfarce', 5],
  ['Encontrar', 25],
  ['Escalar', 20],
  ['Escutar', 20],
  ['Furtividade', 20],
  ['História', 5],
  ['Intimidação', 15],
  ['Lábia', 5],
  ['Lutar (Briga)', 25],
  ['Medicina', 1],
  ['Mitos de Cthulhu', 0],
  ['Natação', 20],
  ['Navegação', 10],
  ['Ocultismo', 5],
  ['Persuasão', 10],
  ['Pilotar', 1],
  ['Primeiros Socorros', 30],
  ['Psicanálise', 1],
  ['Psicologia', 10],
  ['Rastrear', 10],
  ['Saltar', 20],
  ['Sobrevivência', 10],
  ['Usar Bibliotecas', 20],
  ['Armas de Fogo (Pistolas)', 20],
  ['Armas de Fogo (Rifles)', 25],
]

/**
 * Call of Cthulhu 7e: one A4 page. Characteristics and skills are percentages;
 * a test rolls 1d100 against the value (half and a fifth for harder successes).
 */
export function coc7Sheet() {
  const f: SheetField[] = [
    text('nome', 'Nome do investigador', 0, 10, 10, 96, 12),
    text('ocupacao', 'Ocupação', 0, 108, 10, 58, 12),
    image('retrato', 'Retrato', 0, 168, 10, 32, 32),
    number('idade', 'Idade', 0, 10, 24, 20, 12),
    text('residencia', 'Residência', 0, 32, 24, 66, 12),
    text('naturalidade', 'Naturalidade', 0, 100, 24, 66, 12),
    title('t_caracteristicas', 'Características', 0, 10, 40, 190),
  ]
  CHARS.forEach(([key, label], i) => {
    const x = 10 + (i % 4) * 48
    const y = 48 + Math.floor(i / 4) * 22
    f.push(
      number(key, label, 0, x, y, 22, 18, { default: 50 }),
      number(`${key}_meio`, '½', 0, x + 23, y, 11, 18, { formula: `floor(@${key} / 2)` }),
      number(`${key}_quinto`, '⅕', 0, x + 35, y, 11, 18, { formula: `floor(@${key} / 5)` }),
    )
  })
  f.push(
    resource('pv', 'Pontos de vida', 0, 10, 94, 46, 16, {
      seat: true,
      max: 'floor((@con + @tam) / 10)',
    }),
    resource('pm', 'Pontos de magia', 0, 58, 94, 46, 16, { max: 'floor(@pod / 5)' }),
    resource('sanidade', 'Sanidade', 0, 106, 94, 46, 16, { max: '99 - @mitos_de_cthulhu' }),
    number('sorte', 'Sorte', 0, 154, 94, 22, 16, { default: 50 }),
    roll('teste_sorte', 'Sorte', 0, 178, 94, 22, 16, '1d100'),
    title('t_pericias', 'Perícias (valor % · clique em Rolar)', 0, 10, 114, 190),
  )
  SKILLS.forEach(([label, base], i) => {
    const key = slug(label)
    const col = i < 18 ? 0 : 1
    const x = col === 0 ? 10 : 106
    const y = 122 + (i % 18) * 7
    f.push(
      number(key, '', 0, x, y, 14, 6.5, { default: base }),
      roll(`r_${key}`, label, 0, x + 15, y, 79, 6.5, '1d100'),
    )
  })
  f.push(
    list('armas', 'Armas (nome · % · dano · alcance)', 0, 10, 251, 94, 36, 5),
    longtext('antecedentes', 'Antecedentes e equipamento', 0, 106, 251, 94, 36),
  )
  return layout(f, 1)
}
