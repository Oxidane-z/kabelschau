// How long the checks take in the browser. Open the built editor (npm run build, npx vite preview), open a
// design in it, and paste this into the console of the page. It starts an engine of its own beside the
// editor's, asks it for reports of the open design, and prints the times in milliseconds. It changes nothing.
await (async () => {
  const { value: { design: doc } } = await kabelschau.execute('design.get'), wire = doc.wires[Math.floor(doc.wires.length / 2)]
  const url = performance.getEntriesByType('resource').map(r => r.name).find(n => /engine\.worker/.test(n))
  const now = () => performance.now(), shown = n => Math.round(n)
  const t0 = now(), worker = new Worker(url, { type: 'module' }), waiting = new Map()
  const ready = new Promise((ok, no) => {
    worker.onmessage = ({ data: m }) => {
      if (m.ready) ok(now() - t0)
      else if (m.fatal) no(new Error(m.fatal))
      else if (m.error) waiting.get(m.seq)?.no(new Error(m.error))
      else waiting.get(m.seq)?.ok(now())
    }
  })
  let seq = 0
  const report = d => new Promise((ok, no) => { waiting.set(++seq, { ok, no }); worker.postMessage({ seq, doc: JSON.stringify(d) }) })
  const timed = async d => { const from = now(); return await report(d) - from }
  const changed = n => ({ ...doc, wires: doc.wires.map(w => (w === wire ? { ...w, signal: `S${n}` } : w)) })
  const start = await ready, first = await timed(doc), again = []
  for (let n = 0; n < 15; n++) again.push(await timed(changed(n)))
  again.sort((a, b) => a - b)
  // ten edits, each sent before the one before it is answered: how long until the last is
  const from = now(), ten = await Promise.all(Array.from({ length: 10 }, (_, n) => report(changed(100 + n))))
  worker.terminate()
  const out = { wires: doc.wires.length, start: shown(start), first: shown(first), 'after a change, middle of 15': shown(again[7]),
    'the slowest of them': shown(again[14]), 'ten at once, the last': shown(ten[9] - from) }
  console.table(out)
  return out
})()
