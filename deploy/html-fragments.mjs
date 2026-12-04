import { parse, parseFragment } from 'parse5'

export function inlineScripts(html) {
  const results = []
  const pending = [parse(html)]
  while (pending.length) {
    const node = pending.pop()
    if (node.tagName === 'script' && !node.attrs.some(attr => attr.name === 'src')) {
      results.push(node.childNodes.map(child => child.value).join(''))
      continue
    }
    pending.push(...(node.childNodes || []).slice().reverse())
  }
  return results
}

export function htmlText(html) {
  const parts = []
  const pending = [parseFragment(html)]
  while (pending.length) {
    const node = pending.pop()
    if (node.nodeName === '#text') parts.push(node.value)
    else if (node.tagName !== 'script' && node.tagName !== 'style') {
      pending.push(...(node.childNodes || []).slice().reverse())
    }
  }
  return parts.join('')
}
