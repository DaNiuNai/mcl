const colors = {
  sky: ['#9cc3ff', '#4374d4', '#2d58aa'],
  blue: ['#7db6fb', '#477aca', '#3157aa'],
  mint: ['#a0e5bd', '#4ea685', '#39795f'],
  clay: ['#dda97a', '#aa7657', '#85523d'],
  gold: ['#ffda8e', '#e7a854', '#bd803f'],
  stone: ['#c0b7e6', '#8175b4', '#5d558e'],
  teal: ['#96d9d7', '#4da4a9', '#337984']
}
function brick(
  x: number,
  y: number,
  w: number,
  h: number,
  c: keyof typeof colors
): React.JSX.Element {
  const [top, left, right] = colors[c],
    a = w / 2,
    b = w / 4
  return (
    <g>
      <path fill={left} d={`M${x - a} ${y}l${a} ${b}v${h}l-${a} -${b}z`} />
      <path fill={right} d={`M${x} ${y + b}l${a} -${b}v${h}l-${a} ${b}z`} />
      <path fill={top} d={`M${x} ${y - b}l${a} ${b}-${a} ${b}-${a} -${b}z`} />
    </g>
  )
}
export default function QuickArt({
  kind
}: {
  kind: 'versions' | 'downloads' | 'multiplayer'
}): React.JSX.Element {
  return (
    <svg className={'quick-art ' + kind} viewBox="0 0 64 64" aria-hidden="true">
      {kind === 'versions' ? (
        <>
          {brick(31, 30, 41, 14, 'clay')}
          {brick(31, 26, 41, 6, 'mint')}
          <path d="m15 31 5 2.5v3L15 34zm10 7 3 1.5v2L25 40z" fill="#c69972" />
          <path d="m37 36 5-2.5v3L37 39z" fill="#714937" />
        </>
      ) : kind === 'downloads' ? (
        <>
          {brick(32, 32, 39, 13, 'stone')}
          {brick(32, 26, 39, 7, 'sky')}
          <path d="m20 32 5 2.5v8l-5-2.5z" fill="#ffdf9b" />
          <path d="m32 15-7 3.5 19.5 9.75 7-3.5z" fill="#a4c6ee" />
        </>
      ) : (
        <>
          {brick(33, 39, 30, 4, 'stone')}
          <path d="M30 18h4v20l-4 2z" fill="#6d617a" />
          <path d="m34 16 16 5-7 4 5 3-14-3z" fill="#e6a353" />
          <path d="m30 19 4-3v9l-4 2z" fill="#bb7c3a" />
          {brick(23, 39, 8, 5, 'mint')}
        </>
      )}
    </svg>
  )
}
