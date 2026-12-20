import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";

export default defineConfig(({ mode }) => ({
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: ["activity-fiddle-subdued.ngrok-free.dev"],
  },

  plugins: [react()],

  resolve: {
    preserveSymlinks: true,
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
  build: {
    sourcemap: false,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("react-dom") || id.includes("react-router") || /[\\/]react[\\/]/.test(id)) return "vendor";
          if (id.includes("@radix-ui")) return "radix";
          if (id.includes("recharts") || id.includes("d3-")) return "recharts";
          if (id.includes("leaflet") || id.includes("maplibre-gl") || id.includes("react-map-gl")) return "maps";
          if (id.includes("lucide-react")) return "lucide";
          if (id.includes("jspdf") || id.includes("html2canvas")) return "pdf";
          if (id.includes("@supabase")) return "supabase";
          if (id.includes("@tanstack")) return "query";
          if (id.includes("date-fns")) return "date-fns";
        },
      },
    },
  },
}));
