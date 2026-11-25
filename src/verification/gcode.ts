/** Independent GRBL-subset analyzer: intentionally imports NO TraceMill or Clipper code.
 * Does not emulate GRBL acceleration, buffers or hardware; fails closed on unknown words.
 */
import type { Analysis, Point3, Segment } from '../cam/contracts'

export function analyzeGcode(text: string): Analysis {
  const pos: Record<'X' | 'Y' | 'Z', number | null> = { X: null, Y: null, Z: null }
  const segments: Segment[] = []
  const modes = new Set<number>()
  let motion: number | null = null, feed = 0, spindle = false, ended = false
  let minZ = Infinity, maxZ = -Infinity, cutLength = 0
  const lines = text.split(/\r?\n/)
  const fail = (i: number, message: string): never => { throw new Error(`G-Code ligne ${i + 1} : ${message}`) }
  for (let i = 0; i < lines.length; i++) {
    const code = lines[i].replace(/\([^()]*\)/g, '').split(';')[0].trim().toUpperCase()
    if (!code) continue
    if (ended) fail(i, 'instruction après la fin du programme')
    if (code.length > 79) fail(i, 'ligne supérieure à 79 caractères utiles')
    const matches = [...code.matchAll(/([A-Z])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g)]
    const leftover = code.replace(/([A-Z])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g, '').trim()
    if (leftover || !matches.length) fail(i, 'syntaxe inconnue')
    const axes: Partial<Record<'X' | 'Y' | 'Z', number>> = {}
    const seen = new Set<string>()
    let dwell = false, motionOnLine = false, endOnLine = false
    for (const [, letter, number] of matches) {
      const value = Number(number)
      if (!Number.isFinite(value)) fail(i, 'nombre non fini')
      if (letter !== 'G' && letter !== 'M' && seen.has(letter)) fail(i, 'mot dupliqué')
      seen.add(letter)
      if (letter === 'G') {
        if ([0, 1].includes(value)) {
          if (motionOnLine) fail(i, 'plusieurs modes de mouvement')
          motion = value; motionOnLine = true
        } else if ([17, 21, 90, 94].includes(value)) modes.add(value)
        else if (value === 4) dwell = true
        else fail(i, `G${value} hors du profil qualifié`)
      } else if (letter === 'M') {
        if (value === 3) spindle = true
        else if (value === 5) spindle = false
        else if ([2, 30].includes(value)) endOnLine = true
        else fail(i, `M${value} hors du profil qualifié`)
      } else if (['X', 'Y', 'Z'].includes(letter)) {
        if (Math.abs(value) > 1000) fail(i, 'coordonnée hors domaine logiciel ±1000 mm')
        axes[letter as 'X' | 'Y' | 'Z'] = value
      } else if (letter === 'F') {
        if (value <= 0 || value > 2000) fail(i, 'avance hors domaine de test')
        feed = value
      } else if (letter === 'S') {
        if (value < 0 || value > 24000) fail(i, 'consigne broche hors domaine de test')
      } else if (letter === 'P') {
        if (value < 0 || value > 10) fail(i, 'temporisation hors domaine')
      } else fail(i, `mot ${letter} inconnu`)
    }
    if (seen.has('P') && !dwell) fail(i, 'P sans G4')
    if (dwell && Object.keys(axes).length) fail(i, 'mouvement dans une temporisation')
    if (Object.keys(axes).length) {
      if (![17, 21, 90, 94].every(m => modes.has(m))) fail(i, 'modes explicites G17 G21 G90 G94 requis')
      if (motion === null) fail(i, 'mode de mouvement inconnu')
      const before = { ...pos }
      const next = { ...pos, ...axes }
      if (next.Z === null) fail(i, 'hauteur initiale inconnue')
      const z = next.Z as number
      if (z < -10 || z > 10) fail(i, 'Z hors enveloppe du prototype')
      const xyChanged = (axes.X !== undefined && axes.X !== pos.X) || (axes.Y !== undefined && axes.Y !== pos.Y)
      if (motion === 0 && xyChanged && (before.Z === null || Math.min(before.Z, z) < 0.5)) fail(i, 'rapide XY trop bas')
      if (motion === 0 && z < 0) fail(i, 'rapide sous la surface')
      if (motion === 1 && (feed <= 0 || !spindle)) fail(i, 'avance ou broche non établie')
      Object.assign(pos, axes)
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z)
      if ([before.X, before.Y, before.Z, pos.X, pos.Y, pos.Z].every(n => n !== null)) {
        const from: Point3 = { x: before.X!, y: before.Y!, z: before.Z! }
        const to: Point3 = { x: pos.X!, y: pos.Y!, z: pos.Z! }
        if (from.x !== to.x || from.y !== to.y || from.z !== to.z) {
          segments.push({ from, to, rapid: motion === 0, line: i + 1, feed })
          if (motion === 1 && Math.min(from.z, to.z) < 0) cutLength += Math.hypot(to.x-from.x, to.y-from.y, to.z-from.z)
        }
      }
    }
    if (endOnLine) {
      if (spindle) fail(i, 'fin avec broche active')
      if (pos.Z === null || pos.Z < 0.5) fail(i, 'fin sans retrait')
      ended = true
    }
  }
  if (!ended || !segments.length) throw new Error('G-Code incomplet : fin ou déplacements absents')
  return { segments, lines: lines.length, minZ, maxZ, cutLength }
}
