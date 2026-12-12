import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Sampled from the official BSC logo (backend/lib/brand.ts).
        "bsc-red": "#cc0404",
        "bsc-blue": "#0454cc",
        brand: {
          50: "#eff7ff",
          100: "#dbedfe",
          200: "#bfe0fe",
          300: "#93cdfd",
          400: "#60b1fa",
          500: "#3b93f6",
          600: "#2474eb",
          700: "#1c5ed8",
          800: "#1e4daf",
          900: "#1e438a",
          950: "#172a54",
        },
        ink: {
          500: "#64748b",
          700: "#334155",
          900: "#0f172a",
        },
      },
      boxShadow: {
        card: "0 1px 2px 0 rgba(15, 23, 42, 0.04), 0 1px 3px 0 rgba(15, 23, 42, 0.06)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
