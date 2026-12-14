// Project a two-peak surface onto the page, like a wireframe figure in a textbook.
function project(u, v) {
  const x = (u - 0.5) * 5
  const y = (v - 0.5) * 4
  const left = Math.exp(-1.6 * ((x + 1.1) ** 2 + (y - 0.2) ** 2))
  const right = Math.exp(-1.3 * ((x - 0.83) ** 2 + (y + 0.34) ** 2))
  const valley = Math.exp(-2 * (x ** 2 + (y - 0.5) ** 2))
  const height = left * 78 + right * 107 - valley * 18
  return [22 + 396 * u + 94 * v, 118 - 19 * u + v * 52 - height]
}

const lines = Array.from({ length: 33 }, (_, row) => {
  const v = row / 32
  const points = Array.from({ length: 101 }, (_, column) =>
    project(column / 100, v).map((value) => value.toFixed(2)).join(','))
  return points.join(' ')
})

export default function SurfacePlot() {
  return (
    <svg className="surface-plot" viewBox="0 0 536 184" aria-hidden="true">
      <defs>
        <pattern id="grid" patternUnits="userSpaceOnUse" width="13" height="13">
          <circle cx="8" cy="8" r="0.75" fill="currentColor" opacity="0.26" />
        </pattern>
        <linearGradient id="ink">
          <stop stopColor="#6b9e78" />
          <stop offset=".32" stopColor="#99b59a" />
          <stop offset=".65" stopColor="#d97742" />
          <stop offset="1" stopColor="#e39469" />
        </linearGradient>
      </defs>
      <rect x="0" y="3" width="536" height="177" fill="url(#grid)" />
      <g fill="none" stroke="currentColor" strokeWidth=".8" opacity=".54" strokeDasharray="3 4">
        <path d="M22 118 116 170 512 151 418 99Z M22 118V25 M418 99V9 M512 151V62" />
      </g>
      <g fill="none" stroke="url(#ink)" strokeWidth="1.05">
        {lines.map((points, row) => <polyline key={row} points={points} />)}
      </g>
    </svg>
  )
}
