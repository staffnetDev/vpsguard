/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        gh: {
          bg:    '#0d1117',
          surface: '#161b22',
          border: '#30363d',
          text:  '#e6edf3',
          muted: '#8b949e',
          accent: '#58a6ff',
          green: '#3fb950',
          yellow: '#d29922',
          red:   '#f85149',
          btn:   '#21262d',
          'btn-hover': '#30363d',
          input: '#0d1117',
        }
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', 'monospace'],
      },
      borderRadius: {
        DEFAULT: '6px',
      }
    },
  },
  plugins: [],
}
