/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        aurora: {
          bg: '#09090D',
          surface: '#15151D',
          primary: '#A78BFA',
          secondary: '#60A5FA',
          muted: '#A1A1AA',
        },
      },
    },
  },
  plugins: [],
};
