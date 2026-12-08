import type { ReactNode } from 'react'
import Icon from './Icon'

type PanelIconName =
  | 'folder'
  | 'runtime'
  | 'memory'
  | 'palette'
  | 'book'
  | 'search'
  | 'filter'
  | 'check'
  | 'terminal'
  | 'heart'
  | 'info'
  | 'external'
  | 'refresh'
  | 'copy'

const icons: Partial<Record<PanelIconName, ReactNode>> = {
  palette: (
    <>
      <path d="M20.5 12.5A8.7 8.7 0 1 0 12 21c1.8 0 2.6-.8 2.6-2 0-.9-.9-1.6-.9-2.4 0-1.1.8-1.6 1.8-1.6h2.1c1.5 0 2.9-.8 2.9-2.5Z" />
      <path d="M7.5 12h.1m1.5-4h.1m4.3-1h.1m3 3h.1" strokeWidth="2.6" />
    </>
  ),
  book: (
    <>
      <path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  filter: <path d="M3 6h18M6 12h12m-9 6h6" />,
  heart: (
    <path d="M20.3 5.8a5.3 5.3 0 0 0-7.5 0l-.8.8-.8-.8a5.3 5.3 0 0 0-7.5 7.5L12 21l8.3-7.7a5.3 5.3 0 0 0 0-7.5Z" />
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M15 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3" />
    </>
  )
}

export function PanelIcon({
  name,
  size = 18
}: {
  name: PanelIconName
  size?: number
}): React.JSX.Element {
  if (!icons[name]) return <Icon name={name === 'runtime' ? 'java' : name} size={size} />
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  )
}

export function PanelCard({
  icon,
  title,
  children
}: {
  icon: PanelIconName
  title: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <section className="prefs-card">
      <h2 className="prefs-card-title">
        <span className="prefs-card-icon">
          <PanelIcon name={icon} />
        </span>
        {title}
      </h2>
      {children}
    </section>
  )
}
