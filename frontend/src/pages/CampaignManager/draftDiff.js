const MAX_LCS_CELLS = 250_000

/**
 * Returns [{ type: 'same' | 'add' | 'del', text }] describing how to turn
 * `before` into `after`, computed on words (whitespace is kept as tokens so
 * the rendered text keeps its original line breaks).
 *
 * Common prefix/suffix tokens are trimmed first, and very large diffs that
 * exceed MAX_LCS_CELLS fall back to a linear delete+add block so the browser
 * never freezes on huge pastes.
 */
export function diffWords(before, after) {
  const safeBefore = typeof before === 'string' ? before : String(before ?? '')
  const safeAfter = typeof after === 'string' ? after : String(after ?? '')

  const a = safeBefore.split(/(\s+)/).filter((t) => t !== '')
  const b = safeAfter.split(/(\s+)/).filter((t) => t !== '')

  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++

  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }

  const parts = []
  const push = (type, text) => {
    if (!text) return
    const last = parts[parts.length - 1]
    if (last && last.type === type) last.text += text
    else parts.push({ type, text })
  }

  if (start > 0) push('same', a.slice(0, start).join(''))

  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)
  const n = midA.length
  const m = midB.length

  if (n === 0 && m === 0) {
    return parts
  }

  if (n === 0) {
    push('add', midB.join(''))
  } else if (m === 0) {
    push('del', midA.join(''))
  } else if (n * m > MAX_LCS_CELLS) {
    push('del', midA.join(''))
    push('add', midB.join(''))
  } else {
    // Longest-common-subsequence table.
    const lcs = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i][j] = midA[i] === midB[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
      }
    }

    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        push('same', midA[i])
        i++
        j++
      } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
        push('del', midA[i++])
      } else {
        push('add', midB[j++])
      }
    }
    while (i < n) push('del', midA[i++])
    while (j < m) push('add', midB[j++])
  }

  if (endA < a.length) push('same', a.slice(endA).join(''))
  return parts
}
