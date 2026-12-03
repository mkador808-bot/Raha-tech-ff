/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        raha: {
          gold: {
            50: '#FFFDF0',
            100: '#FEF9C3',
            200: '#FEF08A',
            300: '#FDE047',
            400: '#EAB308',
            500: '#D99427', // Official Brand Gold
            600: '#C57E1A',
            700: '#A16207',
            800: '#854D0E',
            900: '#713F12',
          },
          warm: {
            50: '#FDFCF7',
            100: '#FAF6EB',
            200: '#F5EED7',
            300: '#EDE0BF',
          },
          dark: {
            900: '#0B0F17',
            800: '#111827',
            700: '#1E293B',
            600: '#334155',
          },
          success: '#10B981',
          error: '#EF4444',
          teal: '#0D9488',
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'var(--font-cairo)', 'sans-serif'],
        arabic: ['var(--font-cairo)', 'sans-serif'],
      },
      borderRadius: {
        '2xl': '1rem',
        '3xl': '1.5rem',
        '4xl': '2rem',
      },
      boxShadow: {
        'soft': '0 4px 20px -2px rgba(217, 148, 39, 0.08), 0 2px 6px -1px rgba(0, 0, 0, 0.04)',
        'soft-lg': '0 10px 30px -4px rgba(217, 148, 39, 0.12), 0 4px 12px -2px rgba(0, 0, 0, 0.05)',
        'gold-glow': '0 0 25px rgba(217, 148, 39, 0.3)',
      },
    },
  },
  plugins: [],
};
