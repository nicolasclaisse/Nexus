// Understood by extensions/github-prs; remains a regular GitHub link without it.
export function githubPrUrl(value) {
  try {
    const url = new URL(value)
    if (url.origin === 'https://github.com' && /^\/[^/]+\/[^/]+\/pull\/[1-9]\d*\/?$/.test(url.pathname) && !url.hash) {
      url.hash = 'qg-pr'
      return url.href
    }
  } catch { /* Preserve the original link if it is not a GitHub PR URL. */ }
  return value
}
