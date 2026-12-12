import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import fs from "node:fs";

let envFileVars: Record<string, string> = {};
try {
  const envContent = fs.readFileSync(".env", "utf8");
  for (const line of envContent.split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*["']?([^"'\r\n]+)["']?/);
    if (match && match[1] && match[2]) {
      envFileVars[match[1]] = match[2].trim();
    }
  }
} catch {
  // ignore
}

const targetUrl =
  process.env.EXTERNAL_SUPABASE_URL ||
  envFileVars.VITE_SUPABASE_URL ||
  envFileVars.SUPABASE_URL ||
  "https://vtvymhcamtpzasixcoty.supabase.co";

const targetAnonKey =
  process.env.EXTERNAL_SUPABASE_ANON_KEY ||
  envFileVars.VITE_SUPABASE_PUBLISHABLE_KEY ||
  envFileVars.SUPABASE_PUBLISHABLE_KEY ||
  "sb_publishable_3goFS5fXbK7g26Q20Zt_iA_qjV_zN7B";

const targetServiceKey =
  process.env.EXTERNAL_SUPABASE_SERVICE_ROLE_KEY ||
  envFileVars.SUPABASE_SERVICE_ROLE_KEY ||
  "";

export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
  },
  vite: {
    define: {
      "import.meta.env['VITE_SUPABASE_URL']": JSON.stringify(targetUrl),
      'import.meta.env["VITE_SUPABASE_URL"]': JSON.stringify(targetUrl),
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(targetUrl),
      "process.env['SUPABASE_URL']": JSON.stringify(targetUrl),
      'process.env["SUPABASE_URL"]': JSON.stringify(targetUrl),
      "process.env.SUPABASE_URL": JSON.stringify(targetUrl),

      "import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY']": JSON.stringify(targetAnonKey),
      'import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"]': JSON.stringify(targetAnonKey),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(targetAnonKey),
      "process.env['SUPABASE_PUBLISHABLE_KEY']": JSON.stringify(targetAnonKey),
      'process.env["SUPABASE_PUBLISHABLE_KEY"]': JSON.stringify(targetAnonKey),
      "process.env.SUPABASE_PUBLISHABLE_KEY": JSON.stringify(targetAnonKey),

      "process.env['SUPABASE_SERVICE_ROLE_KEY']": JSON.stringify(targetServiceKey),
      'process.env["SUPABASE_SERVICE_ROLE_KEY"]': JSON.stringify(targetServiceKey),
      "process.env.SUPABASE_SERVICE_ROLE_KEY": JSON.stringify(targetServiceKey),
    },
  },
});
