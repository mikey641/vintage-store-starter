import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        cream: "#F5F0EB",
        "cream-card": "#FAF7F3",
        brown: {
          DEFAULT: "#1A1613",
          muted: "#7A7068",
        },
        terracotta: {
          DEFAULT: "#000000",
          soft: "#E8A090",
        },
        olive: "#5A6B4A",
      },
      fontFamily: {
        syne: ["var(--font-syne)", "sans-serif"],
        dm: ["var(--font-dm-sans)", "sans-serif"],
        heebo: ["var(--font-heebo)", "sans-serif"],
      },
      aspectRatio: {
        "3/4": "3 / 4",
      },
    },
  },
  plugins: [],
};

export default config;
