/* eslint-disable @typescript-eslint/no-require-imports -- npm loads this helper as CommonJS. */
const { entries } = require('tar')
const { minimatch } = require('minimatch')
const normalize = value => value.replace(/\\+/g, '/').replace(/^\.\/|^\./, '')

module.exports = async (tarballs, opts = {}) => {
  const files = new Set(), refs = new Map(), filters = opts.diffFiles || []
  for (const { item, prefix } of [].concat(tarballs)) {
    for await (const entry of entries(item)) {
      if (entry.type !== 'File') continue
      const name = normalize(entry.path)
      const included = !filters.length || filters.some(value => {
        const pattern = normalize(value)
        return minimatch(name, `{package/,}${pattern}`, { matchBase: pattern.startsWith('*') })
          || name.startsWith(pattern) || name.startsWith(`package/${pattern}`)
      })
      if (!included) continue
      const key = entry.path.replace(/^[^/]+\/?/, '')
      files.add(key)
      const content = Buffer.from(await entry.arrayBuffer()).toString('utf8')
      refs.set(`${prefix}${key}`, { content, mode: `100${entry.mode.toString(8)}` })
    }
  }
  return { files, refs }
}
