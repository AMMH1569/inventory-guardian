import { defineConfig } from "@lovable.dev/vite-tanstack-config";

const customUrl = process.env.EXTERNAL_SUPABASE_URL;
const customAnonKey = process.env.EXTERNAL_SUPABASE_ANON_KEY;
const customServiceKey = process.env.EXTERNAL_SUPABASE_SERVICE_ROLE_KEY;

export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
  },
  vite: {
    define: {
      ...(customUrl ? {
        "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(customUrl),
        "process.env.SUPABASE_URL": JSON.stringify(customUrl),
      } : {}),
      ...(customAnonKey ? {
        "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(customAnonKey),
        "process.env.SUPABASE_PUBLISHABLE_KEY": JSON.stringify(customAnonKey),
      } : {}),
      ...(customServiceKey ? {
        "process.env.SUPABASE_SERVICE_ROLE_KEY": JSON.stringify(customServiceKey),
      } : {}),
    },
  },
});
