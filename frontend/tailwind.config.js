import plugin from 'tailwindcss/plugin';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      // FONT_OUTFIT_V1: i Tailwind-ov font-sans (preflight, html) koristi Outfit
      fontFamily: {
        sans: ['"Outfit Variable"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        brand: {
          50:  '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',   // UI_FIX_V1: koriste se u ~38 mesta (linkovi, oznake), a nisu postojale
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          900: '#1e1b4b',
        },
      },
    },
  },
  // TABLET_V1: tab: = tablet (sirok ekran koji se dodiruje prstom); isti uslov kao useTablet() i blok u index.css
  plugins: [plugin(({ addVariant }) => addVariant('tab', '@media (min-width: 640px) and (pointer: coarse)'))],
};
