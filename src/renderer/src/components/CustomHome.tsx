import { useEffect, useState } from 'react'
import type { HomeCard } from '../../../shared/desktop'
function parse(raw: string): HomeCard[] {
  if (!raw.trim()) return []
  if (raw.trimStart().startsWith('<')) {
    const xml = new DOMParser().parseFromString(
      raw.replace(/^\s*<\?xml[^>]+>/, ''),
      'application/xml'
    )
    const docs = xml.getElementsByTagName('parsererror').length
      ? new DOMParser().parseFromString(
          '<Root xmlns:local="urn:pcl" xmlns:x="urn:x">' + raw + '</Root>',
          'application/xml'
        )
      : xml
    if (docs.getElementsByTagName('parsererror').length) throw Error('主页 XAML 格式无效')
    const all = Array.from(docs.querySelectorAll('*')),
      cards = all.filter((x) => x.localName === 'MyCard'),
      result: HomeCard[] = []
    for (const node of cards.length ? cards : [docs.documentElement]) {
      const lines = Array.from(node.querySelectorAll('*')).flatMap((e) =>
        e.hasAttribute('Text')
          ? [e.getAttribute('Text')!]
          : e.children.length === 0 && e.textContent?.trim()
            ? [e.textContent.trim()]
            : []
      )
      result.push({ title: node.getAttribute('Title') ?? '自定义主页', text: lines.join('\n') })
      for (const child of node.querySelectorAll('*')) {
        const type = Array.from(child.attributes).find((a) => a.name.endsWith('EventType'))?.value
        const url = Array.from(child.attributes).find((a) => a.name.endsWith('EventData'))?.value
        if (type === '打开网页' && url && /^https?:\/\//.test(url))
          result.push({ title: child.getAttribute('Text') || '打开网页', text: '', link: url })
      }
    }
    return result
  }
  const json = JSON.parse(raw),
    cards = Array.isArray(json) ? json : json.cards
  if (!Array.isArray(cards)) throw Error('JSON 主页须包含 cards 数组')
  return cards.slice(0, 100).map((x) => ({
    title: String(x.title || ''),
    text: String(x.text || ''),
    link: typeof x.link === 'string' && /^https?:\/\//.test(x.link) ? x.link : undefined
  }))
}
export default function CustomHome({ source }: { source: string }): React.JSX.Element {
  const [cards, setCards] = useState<HomeCard[]>([]),
    [msg, setMsg] = useState(''),
    [n, setN] = useState(0)
  useEffect(() => {
    let live = true
    window.api
      .loadHome()
      .then(parse)
      .then((rows) => {
        if (live) {
          setCards(rows)
          setMsg('')
        }
      })
      .catch((e) => {
        if (live) setMsg(String(e))
      })
    return () => {
      live = false
    }
  }, [source, n])
  return (
    <section className="extras-panel">
      <div className="extras-row">
        <h2>自定义主页</h2>
        <button onClick={() => setN(n + 1)}>刷新</button>
      </div>
      {msg ? (
        <p role="alert">{msg}</p>
      ) : (
        cards.map((c, i) => (
          <article key={i}>
            <h3>{c.title}</h3>
            <p style={{ whiteSpace: 'pre-line' }}>{c.text}</p>
            {c.link && (
              <button
                onClick={() => void window.api.contentLink(c.link!).catch((e) => setMsg(String(e)))}
              >
                打开链接 ↗
              </button>
            )}
          </article>
        ))
      )}
    </section>
  )
}
