// Only GitHub's native Update branch endpoint: no checkout, local Git, rebase or conflict resolution.
export function validateUpdates(entries, repos) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 50) throw new Error('sélection invalide : de 1 à 50 PR')
  const allowed = new Set(repos.map(repo => repo.repo))
  const seen = new Set()
  return entries.map(entry => {
    if (!entry || !allowed.has(entry.repo) || !Number.isSafeInteger(entry.number) || entry.number < 1) throw new Error('PR ou dépôt invalide')
    const key = `${entry.repo}#${entry.number}`
    if (seen.has(key)) throw new Error('PR dupliquée')
    seen.add(key)
    return { repo: entry.repo, number: entry.number }
  })
}

export async function updateBranches(entries, { request, repos, accounts }) {
  const selections = validateUpdates(entries, repos)
  const results = []
  for (const { repo, number } of selections) {
    const result = { repo, number }
    try {
      const pr = await request(['api', `repos/${repo}/pulls/${number}`])
      if (pr.state !== 'open' || pr.merged) {
        results.push({ ...result, status: 'skipped', message: 'PR fermée ou mergée' }); continue
      }
      if (!accounts.some(account => account.toLowerCase() === pr.user?.login?.toLowerCase())) {
        results.push({ ...result, status: 'skipped', message: 'PR d’un autre auteur' }); continue
      }
      const baseName = repos.find(item => item.repo === repo)?.base
      if (!baseName || pr.base?.ref !== baseName) {
        results.push({ ...result, status: 'skipped', message: 'La branche cible ne correspond pas aux réglages' }); continue
      }
      if (pr.mergeable === false) {
        results.push({ ...result, status: 'conflict', message: 'Conflits à résoudre manuellement' }); continue
      }
      const head = pr.head?.sha, base = pr.base?.sha
      if (![head, base].every(sha => typeof sha === 'string' && /^[a-f0-9]{40,64}$/.test(sha))) throw new Error('invalid SHA')
      const comparison = await request(['api', `repos/${repo}/compare/${base}...${head}`])
      if (!Number.isSafeInteger(comparison.behind_by) || comparison.behind_by < 0) throw new Error('invalid comparison')
      if (comparison.behind_by === 0) {
        results.push({ ...result, status: 'current', message: 'Déjà à jour avec la branche cible' }); continue
      }
      await request(['api', '--method', 'PUT', `repos/${repo}/pulls/${number}/update-branch`, '-f', `expected_head_sha=${head}`])
      results.push({ ...result, status: 'requested', message: 'Mise à jour demandée à GitHub' })
    } catch (error) {
      const diagnostic = `${error.stderr ?? ''} ${error.message ?? ''}`
      const message = /HTTP 422|HTTP 409/.test(diagnostic)
        ? 'GitHub refuse la mise à jour : conflit, branche modifiée ou règle du dépôt. Actualise la PR.'
        : /HTTP 403|HTTP 401/.test(diagnostic) ? 'Accès refusé par GitHub'
          : 'Impossible de vérifier ou mettre à jour cette PR. Réessaie après actualisation.'
      results.push({ ...result, status: 'failed', message })
    }
  }
  return { results }
}
