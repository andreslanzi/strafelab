/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      screens: {
        xs: '480px',
      },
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
        // Semantic — success/error/warning signal glyphs (never fills)
        semantic: {
          success: '#22c55e',  // green-500
          error:   '#ef4444',  // red-500
          warning: '#f97316',  // orange-500
        },
        // Tournament status stripe colors (3px left stripe ONLY)
        status: {
          open:    '#10b981',  // emerald-500 — registration open
          ongoing: '#3b82f6',  // blue-500 — in progress
          draft:   '#8b5cf6',  // violet-500 — draft / setup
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
        sans:    ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'],
        display: ['"Barlow Condensed"', 'system-ui', 'sans-serif'],
      },
      // ── Framer typography scale ──────────────────────────────────────────
      // Exact values from getdesign.md/framer — display uses Barlow Condensed
      // as the GT Walsheim substitute. Body uses Inter Variable.
      // Usage: text-display-xxl, text-display-xl, text-display-lg, etc.
      fontSize: {
        'display-xxl': ['110px', { lineHeight: '0.85',  letterSpacing: '-5.5px',  fontWeight: '700' }],
        'display-xl':  ['85px',  { lineHeight: '0.95',  letterSpacing: '-4.25px', fontWeight: '700' }],
        'display-lg':  ['62px',  { lineHeight: '1.00',  letterSpacing: '-3.1px',  fontWeight: '700' }],
        'display-md':  ['32px',  { lineHeight: '1.13',  letterSpacing: '-1.0px',  fontWeight: '700' }],
        'headline':    ['22px',  { lineHeight: '1.20',  letterSpacing: '-0.8px',  fontWeight: '700' }],
        'subhead':     ['24px',  { lineHeight: '1.30',  letterSpacing: '-0.01px', fontWeight: '400' }],
        'body-lg':     ['18px',  { lineHeight: '1.30',  letterSpacing: '-0.18px', fontWeight: '400' }],
        'body':        ['15px',  { lineHeight: '1.30',  letterSpacing: '-0.15px', fontWeight: '400' }],
        'body-sm':     ['14px',  { lineHeight: '1.40',  letterSpacing: '-0.14px', fontWeight: '500' }],
        'caption':     ['13px',  { lineHeight: '1.20',  letterSpacing: '-0.13px', fontWeight: '500' }],
        'micro':       ['12px',  { lineHeight: '1.20',  letterSpacing: '-0.12px', fontWeight: '400' }],
        'button':      ['14px',  { lineHeight: '1.0',   letterSpacing: '-0.14px', fontWeight: '500' }],
      },
      // ── Framer border-radius scale ───────────────────────────────────────
      // Overrides Tailwind defaults to match Framer's extracted radius set.
      // xs=4  sm=6  md=10  lg=15  xl=20  xxl=30  pill=100  full=9999
      borderRadius: {
        xs:   '4px',
        sm:   '6px',
        md:   '10px',
        lg:   '15px',
        xl:   '20px',
        xxl:  '30px',
        pill: '100px',
        full: '9999px',
      },
      // ── Framer spacing scale ─────────────────────────────────────────────
      // Base unit 5px (Framer uses 5/10/15/20/30 increments).
      // Named tokens coexist alongside Tailwind's numeric scale.
      // Usage: p-md, mt-section, gap-xl, etc.
      spacing: {
        'hair':    '1px',
        'xxs':     '4px',
        'xs':      '8px',
        'sm':      '12px',
        'md':      '15px',
        'lg':      '20px',
        'xl':      '30px',
        'xxl':     '40px',
        'section': '96px',
      },
    },
  },
  plugins: [],
}
