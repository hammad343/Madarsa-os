import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        urdu: ["var(--font-nastaliq)", "var(--font-naskh)", "serif"],
        naskh: ["var(--font-naskh)", "serif"],
      },
    },
  },
  plugins: [],
};

export default config;
