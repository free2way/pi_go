/* eslint-disable @typescript-eslint/no-require-imports -- npm loads this bridge as CommonJS. */
const tar = require('tar')
const { Readable, Writable, pipeline } = require('node:stream')
const { Minipass } = require('minipass')

// npm's callers still use Node streams. All archive parsing and validation
// remain in tar 8; this bridge only adapts stream transport and completion.
const create = (options, files) => {
  if (options.file) return tar.create(options, files)
  const output = new Minipass()
  pipeline(Readable.fromWeb(tar.create(options, files)), output, error => {
    if (error) output.destroy(error)
  })
  return output
}
const extract = (options, files) => {
  if (options.file || options.input) return tar.extract(options, files)
  const channel = new TransformStream()
  const writer = channel.writable.getWriter()
  const operation = tar.extract({ ...options, input: channel.readable }, files)
  const output = new Writable({
    write(chunk, encoding, callback) { writer.write(chunk).then(() => callback(), callback) },
    final(callback) {
      writer.close().then(() => operation).then(() => {
        output.emit('end')
        callback()
      }, callback)
    },
    destroy(error, callback) {
      writer.abort(error).catch(() => {})
      callback(error)
    },
  })
  operation.catch(error => output.destroy(error))
  return output
}
module.exports = { ...tar, c: create, create, x: extract, extract }
