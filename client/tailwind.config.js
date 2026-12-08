/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F6F2EA',
        card: '#FFFDF8',
        ink: { DEFAULT: '#1B1A17', soft: '#5C5850', faint: '#9C978C' },
        line: '#E6DFD2',
        clash: { red: '#FF5A3C', yellow: '#FFC23D', blue: '#2E6BFF', green: '#24B47E', pink: '#FF5FA2' },
      },
      fontFamily: {
        display: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'],
        sans: ['"DM Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 0 rgba(27,26,23,.04), 0 8px 24px -12px rgba(27,26,23,.18)',
        pop: '0 2px 0 #1B1A17',
        lift: '0 4px 0 #1B1A17',
      },
      borderRadius: { blob: '42% 58% 55% 45% / 48% 42% 58% 52%' },
    },
  },
  plugins: [],
};
