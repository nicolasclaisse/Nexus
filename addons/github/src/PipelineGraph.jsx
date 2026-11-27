import { Button, Notice } from '@qg/ui/chakra'
import { useState } from 'react'
import JobSteps from './JobSteps.jsx'
import { toneOf as toneOfState } from './tones.js'

/** 24 → « 24s », 167 → « 2m 47s », comme GitHub. */
function duration(seconds) {
  if (seconds == null) return null
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return s ? `${m}m ${s}s` : `${m}m`
}

/** « e2e-tests (vigiNot) » sous le noeud « e2e-tests » se lit « vigiNot » : le nom du job est déjà en entête. */
function matrixLabel(instanceName, nodeId) {
  const inside = /\(([^)]*)\)\s*$/.exec(instanceName)
  if (inside) return inside[1]
  return instanceName.startsWith(nodeId) ? instanceName.slice(nodeId.length).replace(/^[\s/-]+/, '') || instanceName : instanceName
}

const WIDTH = 260
const ROW = 32
const MARGIN = 9
const HEADER = 26
const SUBROW = 26
const GAP_X = 74
const GAP_Y = 18
const RADIUS = 8

function toneOfNode(instances, missing, pending) {
  if (pending) return 'waiting'
  if (missing) return 'missing'
  const tones = instances.map((instance) => toneOfState(instance.conclusion ?? instance.status))
  if (!tones.length) return 'neutral'
  if (tones.some((tone) => tone === 'bad')) return 'bad'
  if (tones.some((tone) => tone === 'waiting')) return 'waiting'
  if (tones.every((tone) => tone === 'skipped')) return 'skipped'
  if (tones.every((tone) => tone === 'ok' || tone === 'skipped')) return 'ok'
  return 'neutral'
}

function intoCards(nodes) {
  const cards = []
  const groups = new Map()

  for (const node of nodes) {
    if (node.matrix) {
      cards.push({
        id: `m:${node.id}`,
        matrix: true,
        column: node.column,
        needs: node.needs,
        nodes: [node],
      })
      continue
    }
    const key = `${node.column}|${[...node.needs].sort().join(',')}`
    const known = groups.get(key)
    if (known) known.nodes.push(node)
    else {
      const card = { id: `g:${key}`, matrix: false, column: node.column, needs: node.needs, nodes: [node] }
      groups.set(key, card)
      cards.push(card)
    }
  }

  const cardOf = new Map()
  for (const card of cards) for (const n of card.nodes) cardOf.set(n.id, card.id)

  for (const card of cards) {
    card.parents = [...new Set(card.needs.map((n) => cardOf.get(n)).filter((id) => id && id !== card.id))]
    card.height = MARGIN * 2 + card.nodes.length * ROW + (card.matrix ? HEADER : 0)
  }

  return transitiveReduction(cards)
}

/**
 * Retire les arêtes qu'un chemin plus long implique déjà.
 *
 * `ci` déclare `needs: [setup, lint, ...]` alors que `lint` dépend lui-même de `setup` : l'arête
 * directe traverse tout le graphe sans rien apprendre. GitHub la masque, et sans cela le dessin
 * devient illisible dès que le flux a une étape finale qui récapitule tout.
 */
function transitiveReduction(cards) {
  const byId = new Map(cards.map((c) => [c.id, c]))

  const reaches = (from, target, exceptDirect, seen = new Set()) => {
    if (seen.has(from)) return false
    seen.add(from)
    for (const p of byId.get(from)?.parents ?? []) {
      if (p === target && from === exceptDirect) continue
      if (p === target) return true
      if (reaches(p, target, exceptDirect, seen)) return true
    }
    return false
  }

  for (const card of cards) {
    card.parents = card.parents.filter((parent) => !reaches(card.id, parent, card.id))
  }
  return cards
}

function layout(cards) {
  const columns = []
  for (const card of cards) (columns[card.column] ??= []).push(card)

  // Les cartes simples avant les matrices : une matrice est un détail d'exécution, elle se lit
  // après le travail qu'elle décline.
  for (const column of columns) {
    column?.sort((a, b) => Number(a.matrix) - Number(b.matrix))
  }

  const heights = columns.map((c) => (c ?? []).reduce((t, x) => t + x.height + GAP_Y, -GAP_Y))
  const totalHeight = Math.max(...heights, 0)

  // Colonnes alignées en haut, comme GitHub : centrer verticalement fait bouger toutes les cartes
  // dès qu'une seule colonne s'allonge, et l'on perd ses repères d'une exécution à l'autre.
  columns.forEach((column, index) => {
    let y = 0
    for (const card of column ?? []) {
      card.x = index * (WIDTH + GAP_X)
      card.y = y
      y += card.height + GAP_Y
    }
  })

  return {
    width: columns.length * (WIDTH + GAP_X) - GAP_X,
    height: totalHeight,
  }
}

/**
 * Un couloir vertical par lien. Sans ce décalage, tous les liens d'une même paire de colonnes
 * empruntent la même abscisse : leurs segments verticaux se superposent au pixel près et l'on ne
 * peut plus suivre aucune ligne.
 */
function path(x1, y1, x2, y2, lane = 0.5) {
  if (Math.abs(y1 - y2) < 2) return `M ${x1} ${y1} H ${x2}`
  const middle = x1 + (x2 - x1) * lane
  const way = y2 > y1 ? 1 : -1
  return [
    `M ${x1} ${y1}`,
    `H ${middle - RADIUS}`,
    `Q ${middle} ${y1} ${middle} ${y1 + way * RADIUS}`,
    `V ${y2 - way * RADIUS}`,
    `Q ${middle} ${y2} ${middle + RADIUS} ${y2}`,
    `H ${x2}`,
  ].join(' ')
}

export default function PipelineGraph({ graph, repo }) {
  const [open, setOpen] = useState(null)
  const [openInstance, setOpenInstance] = useState(null)
  const [expanded, setExpanded] = useState(() => new Set())

  const cards = intoCards(graph.nodes)
  for (const card of cards) {
    if (card.matrix && expanded.has(card.id)) card.height += card.nodes[0].instances.length * SUBROW
  }
  const { width, height } = layout(cards)

  const toggleMatrix = (id) => setExpanded((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const openJob = (nodeId, instanceName) => {
    setOpen(nodeId)
    setOpenInstance(instanceName)
  }
  const byId = new Map(cards.map((c) => [c.id, c]))

  // Ancrage sur la PREMIÈRE ligne, comme GitHub : au milieu d'une carte de cinq tâches, le trait
  // semble partir de nulle part et l'œil ne le rattache à rien.
  const anchor = (card) => ({
    y: card.y + (card.matrix ? HEADER : 0) + MARGIN + ROW / 2,
  })

  const raw = cards.flatMap((card) =>
    card.parents.map((parentId) => ({ card, parent: byId.get(parentId) })),
  )

  // Le couloir appartient à la CIBLE quand plusieurs traits y convergent - ils fusionnent alors
  // avant d'y entrer, au lieu de descendre en parallèle. Sinon il appartient à la SOURCE, ce qui
  // fait partager leur tronc aux traits partis du même endroit. Un couloir par lien les
  // séparerait tous ; un couloir unique les superposerait au pixel près.
  const groupOf = (entry) =>
    entry.card.parents.length > 1 ? `c:${entry.card.id}` : `s:${entry.parent.id}`

  const byColumn = new Map()
  for (const entry of raw) {
    const column = entry.parent.column
    const list = byColumn.get(column) ?? []
    const g = groupOf(entry)
    if (!list.includes(g)) list.push(g)
    byColumn.set(column, list)
  }

  const lanes = new Map()
  for (const [column, groups] of byColumn) {
    groups.forEach((g, i) => {
      const part = groups.length === 1 ? 0.5 : 0.32 + (0.4 * i) / (groups.length - 1)
      lanes.set(`${column}:${g}`, part)
    })
  }

  const links = raw.map((entry) => {
    const { card, parent } = entry
    return {
      key: `${parent.id}->${card.id}`,
      d: path(parent.x + WIDTH, anchor(parent).y, card.x, anchor(card).y, lanes.get(`${parent.column}:${groupOf(entry)}`)),
      tone: toneOfNode(
        parent.nodes.flatMap((n) => n.instances),
        parent.nodes.every((n) => n.missing),
        parent.nodes.every((n) => n.pending),
      ),
      from: { x: parent.x + WIDTH, y: anchor(parent).y },
      to: { x: card.x, y: anchor(card).y },
    }
  })

  const openNode = open ? graph.nodes.find((n) => n.id === open) : null

  return (
    <div className="graph-block">
      <div className="graph-scroll">
        <div className="graph" style={{ width, height }}>
          <svg width={width} height={height} className="graph-links">
            {links.map((l) => (
              <g key={l.key}>
                <path d={l.d} className={`link link-${l.tone}`} />
                <circle cx={l.from.x} cy={l.from.y} r="3" className={`anchor anchor-${l.tone}`} />
                <circle cx={l.to.x} cy={l.to.y} r="3" className={`anchor anchor-${l.tone}`} />
              </g>
            ))}
          </svg>

          {cards.map((card) => (
            <div
              key={card.id}
              className={`card ${card.matrix ? 'card-matrix' : ''}`}
              style={{ left: card.x, top: card.y, width: WIDTH, height: card.height }}
            >
              {card.matrix && <div className="card-header">Matrice : {card.nodes[0].id}</div>}

              {card.nodes.map((node) => {
                const tone = toneOfNode(node.instances, node.missing, node.pending)
                const done = node.instances.filter((i) => i.conclusion === 'success').length
                return (
                  <Button
                    key={node.id}
                    className={`row row-${tone} ${open === node.id ? 'row-open' : ''}`}
                    style={{ height: ROW }}
                    onClick={() => (card.matrix
                      ? toggleMatrix(card.id)
                      : openJob(open === node.id ? null : node.id, null))}
                    title={
                      node.pending
                        ? `${node.name} - pas encore démarré, il attend ses dépendances`
                        : node.missing
                          ? `${node.name} - déclaré, jamais exécuté`
                          : node.name
                    }
                  >
                    <span className={`pipeline-dot pipeline-dot-${tone}`} />
                    <span className="row-name">
                      {node.pending
                        ? `${node.name} - en attente`
                        : card.matrix
                          ? `${done}/${node.instances.length} tâche${node.instances.length > 1 ? 's' : ''} terminée${node.instances.length > 1 ? 's' : ''}`
                          : node.name}
                    </span>
                    {card.matrix
                      ? <span className="row-duration">{expanded.has(card.id) ? '\u25be' : '\u25b8'}</span>
                      : duration(node.instances[0]?.durationS) && (
                        <span className="row-duration">{duration(node.instances[0].durationS)}</span>
                      )}
                  </Button>
                )
              })}

              {card.matrix && expanded.has(card.id) && card.nodes[0].instances.map((instance) => {
                const tone = toneOfState(instance.conclusion ?? instance.status)
                return (
                  <Button
                    key={instance.name}
                    className={`row matrix-job row-${tone} ${openInstance === instance.name ? 'row-open' : ''}`}
                    style={{ height: SUBROW }}
                    onClick={() => openJob(card.nodes[0].id, instance.name)}
                    title={instance.name}
                  >
                    <span className={`pipeline-dot pipeline-dot-${tone}`} />
                    <span className="row-name">{matrixLabel(instance.name, card.nodes[0].id)}</span>
                    {duration(instance.durationS) && (
                      <span className="row-duration">{duration(instance.durationS)}</span>
                    )}
                  </Button>
                )
              })}
            </div>
          ))}
        </div>
      </div>

      {openNode && (
        <div className="node-detail">
          <div className="job-head">
            <span>{openNode.name}</span>
            <span className="mono soft">{openNode.id}</span>
          </div>

          {openNode.pending && (
            <Notice>Pas encore démarré : il attend que ses dépendances aboutissent.</Notice>
          )}

          {openNode.missing && (
            <Notice status="warning">
              Déclaré dans le flux, jamais exécuté.
              {openNode.condition && <> Sa condition : <code>{openNode.condition}</code></>}
            </Notice>
          )}

          {openNode.instances
            .filter((instance) => !openInstance || instance.name === openInstance)
            .map((instance) => (
              <JobSteps key={instance.name} repo={repo} instance={instance} />
            ))}
        </div>
      )}
    </div>
  )
}
