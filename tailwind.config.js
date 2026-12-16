/** @type {import('tailwindcss').Config} */
export default {
  content: ['./client/index.html', './client/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      transitionTimingFunction: {
        apple: 'cubic-bezier(0.22, 1, 0.36, 1)',
        morph: 'cubic-bezier(0.32, 0.72, 0, 1)',
      },
      boxShadow: {
        glass:
          'inset 0 1px 0 rgba(255,255,255,0.9), inset 0 -1px 0 rgba(16,185,129,0.08), 0 12px 32px -10px rgba(6,78,59,0.12)',
        'glass-sm':
          'inset 0 1px 0 rgba(255,255,255,0.88), 0 6px 20px -6px rgba(6,78,59,0.10)',
        'glass-lg':
          'inset 0 1px 0 rgba(255,255,255,0.95), 0 24px 56px -14px rgba(6,78,59,0.20)',
      },
    },
  },
  plugins: [],
};
