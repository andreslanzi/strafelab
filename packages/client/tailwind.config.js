/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#e6f8ff',
          100: '#b3ecff',
          200: '#66d9ff',
          300: '#33ccff',
          400: '#00bfff',
          500: '#00b4ff',
          600: '#0099e6',
          700: '#007ab8',
          800: '#005c8a',
          900: '#003d5c',
          950: '#001a2b',
        },
        // Framer gradient spotlight card colors
        spotlight: {
          violet:  '#6a4cf5',
          magenta: '#d44df0',
          orange:  '#ff7a3d',
          coral:   '#ff5577',
        },
        // Slate is overridden with CSS variables so it auto-adapts between
        // light and dark modes. Components can use `text-slate-300` etc.
        // without needing explicit `dark:` variants everywhere.
        // Values defined in index.css under :root (light) and .dark.
        slate: {
          50:  'rgb(var(--sl-50)  / <alpha-value>)',
          100: 'rgb(var(--sl-100) / <alpha-value>)',
          200: 'rgb(var(--sl-200) / <alpha-value>)',
          300: 'rgb(var(--sl-300) / <alpha-value>)',
          400: 'rgb(var(--sl-400) / <alpha-value>)',
          500: 'rgb(var(--sl-500) / <alpha-value>)',
          600: 'rgb(var(--sl-600) / <alpha-value>)',
          700: 'rgb(var(--sl-700) / <alpha-value>)',
          800: 'rgb(var(--sl-800) / <alpha-value>)',
          900: 'rgb(var(--sl-900) / <alpha-value>)',
          950: 'rgb(var(--sl-950) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans:    ['Inter', 'system-ui', 'sans-serif'],
        display: ['"Barlow Condensed"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
