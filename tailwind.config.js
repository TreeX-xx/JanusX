/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/**/*.{html,tsx,ts,css}'],
  theme: {
    extend: {
      colors: {
        primary: 'var(--primary)',
        'bg-dark': 'var(--bg-dark)',
        'bg-darker': 'var(--bg-darker)',
        'surface': 'var(--surface)',
        'border-subtle': 'var(--shell-border-soft)',
      },
      fontFamily: {
        mono: ['SF Mono', 'Consolas', 'Monaco', 'monospace'],
      },
    },
  },
  plugins: [],
}
