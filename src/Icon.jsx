const paths = {
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.6 2.55C12.4 12.2 12 12.5 12 14m0 3v.1',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
  file: 'M5 3a1 1 0 0 1 1-1h8l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1ZM14 2v6h5M8 13h8m-8 4h5',
  external: 'M14 3h7v7m0-7L11 13M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  expand: 'M8 3H3v5M16 3h5v5M3 16v5h5m8 0h5v-5',
  left: 'M14.5 5 7.5 12l7 7',
  right: 'M9.5 5l7 7-7 7',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  send: 'M5 12h14M12 5l7 7-7 7',
  arrow: 'M6 18 18 6M7 6h11v11',
  copy: 'M9 9h11v12H9zM15 6V3H4v12h2',
  source: 'M12 3 4 6v5q0 7 8 10 8-3 8-10V6ZM8.5 12l2.5 2.5 5-5',
  book: 'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15',
}

export default function Icon({ name, size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}
