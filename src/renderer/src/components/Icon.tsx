import type { ReactNode } from 'react'

const paths: Record<string, ReactNode> = {
  home: (
    <>
      <path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z" />
    </>
  ),
  play: <path d="m7 4 13 8-13 8z" />,
  box: (
    <>
      <path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5" />
    </>
  ),
  stack: (
    <>
      <path d="m12 3 10 5-10 5L2 8zm-9 9 9 4.5 9-4.5m-18 4 9 4.5 9-4.5" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4" />
    </>
  ),
  network: (
    <>
      <rect x="9" y="3" width="6" height="5" rx="1" />
      <rect x="2" y="16" width="7" height="5" rx="1" />
      <rect x="15" y="16" width="7" height="5" rx="1" />
      <path d="M12 8v4m-6.5 4v-4h13v4" />
    </>
  ),
  settings: (
    <>
      <path d="m10 3-.6 2.2-2 .9-2-.7-2 3.2 1.5 1.7-.1 2.4-1.5 1.6 2 3.4 2.2-.5 1.9 1.1.5 2.1h3.8l.6-2.1 2-1.1 2.1.6 2-3.4-1.5-1.7v-2.3l1.5-1.7-2-3.3-2.1.6-2-1-.6-2z" />
      <circle cx="11.9" cy="11.8" r="3.2" />
    </>
  ),
  more: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.4" />
      <rect x="14" y="3" width="7" height="7" rx="1.4" />
      <rect x="3" y="14" width="7" height="7" rx="1.4" />
      <rect x="14" y="14" width="7" height="7" rx="1.4" />
    </>
  ),
  tasks: (
    <>
      <path d="M9 5h11M9 12h11M9 19h11m-17-14 1 1 2-3m-3 9 1 1 2-3m-3 9 1 1 2-3" />
    </>
  ),
  java: (
    <>
      <path d="M4 10h13v4a6.5 6.5 0 0 1-13 0zm13 1h2a2.5 2.5 0 0 1 0 5h-2M4 21h14M7 7c-2-3 3-2 1-5m4 5c-2-2 3-2 2-5" />
    </>
  ),
  folder: (
    <path d="M3 7V5a1 1 0 0 1 1-1h5l2.5 3H20a1 1 0 0 1 1 1v10.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
  ),
  memory: (
    <>
      <rect x="5.5" y="5.5" width="13" height="13" rx="2" />
      <path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3" />
      <rect x="9" y="9" width="6" height="6" rx=".5" />
    </>
  ),
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  chevron: <path d="m9 5 7 7-7 7" />,
  swap: <path d="m4 8 4-4m-4 4h15m1 8-4 4m4-4H5" />,
  refresh: (
    <>
      <path d="M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5m-4 7a8 8 0 0 0 14 2l3-3m0 5v-5h-5" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-2c0-6 16-6 16 0v2" />
    </>
  ),
  terminal: (
    <>
      <rect x="2.5" y="4" width="19" height="16" rx="2" />
      <path d="m6 9 3 3-3 3m6 0h5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  close: <path d="m5 5 14 14M19 5 5 19" />,
  minimize: <path d="M5 12h14" />,
  maximize: <rect x="5" y="5" width="14" height="14" rx="1" />,
  check: <path d="m4 12 5 5L20 6" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6m0-11v.5" />
    </>
  ),
  shield: (
    <>
      <path d="m12 2 8 3v6c0 4-3 8-8 11-5-3-8-7-8-11V5z" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  external: (
    <>
      <path d="M13 4h7v7m0-7L9 15m1-10H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5" />
    </>
  )
}
export default function Icon({
  name,
  size = 19
}: {
  name: string
  size?: number
}): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}
export function BrandMark(): React.JSX.Element {
  return (
    <svg className="brand-mark" viewBox="0 0 44 44" aria-hidden="true">
      <rect width="44" height="44" rx="11" fill="#6190ff" />
      <path d="m22 6 14 8-14 8-14-8z" fill="#fff" />
      <path d="m8 17 12 7v14L8 31z" fill="#c3daff" />
      <path d="m24 24 12-7v7l-6 3.5v7L24 38z" fill="#e8f1ff" />
    </svg>
  )
}
export function Avatar({ image }: { image?: string } = {}): React.JSX.Element {
  if (image)
    return <img className="avatar" alt="" src={image} style={{ imageRendering: 'pixelated' }} />

  return (
    <svg className="avatar" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      <rect width="16" height="16" fill="#83b1bb" />
      <path d="M2 16v-3h3v-2h6v2h3v3" fill="#3f6379" />
      <path d="M4 4h8v7h-2v2H6v-2H4z" fill="#e2ad84" />
      <path d="M3 3h2V2h7v2h1v4h-2V5H8v1H5v2H3z" fill="#503e38" />
      <path d="M4 3h7v1H4z" fill="#735747" />
      <path d="M5 8h2v1H5zm4 0h2v1H9z" fill="#473c40" />
      <path d="M7 11h3v1H7z" fill="#b37e63" />
      <path d="M5 13h6v1H5z" fill="#b2a46c" />
    </svg>
  )
}
