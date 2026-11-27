export function positionForDrop(lists, cardId, sourceId, targetId, targetCardId = null, after = false) {
  const source = lists?.find(list => list.id === sourceId), target = lists?.find(list => list.id === targetId)
  const moving = source?.cards.find(card => card.id === cardId)
  if (!moving || !target || targetCardId === cardId) return null
  const remaining = target.cards.filter(card => card.id !== cardId)
  const targetIndex = targetCardId ? remaining.findIndex(card => card.id === targetCardId) : remaining.length
  if (targetIndex < 0) return null
  const insertion = Math.min(remaining.length, targetIndex + (targetCardId && after ? 1 : 0))
  if (sourceId === targetId) {
    const reordered = [...remaining]; reordered.splice(insertion, 0, moving)
    if (reordered.every((card, index) => card.id === source.cards[index].id)) return null
  }
  let pos
  if (insertion === 0) pos = 'top'
  else if (insertion === remaining.length) pos = 'bottom'
  else {
    const before = remaining[insertion - 1].pos, next = remaining[insertion].pos
    if (!Number.isFinite(before) || !Number.isFinite(next) || next <= before) return null
    pos = (before + next) / 2
  }
  return { ...(sourceId !== targetId ? { listId: targetId } : {}), pos }
}
