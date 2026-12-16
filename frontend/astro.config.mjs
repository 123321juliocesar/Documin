import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';

const envDir = fileURLToPath(new URL('../', import.meta.url));
const env = loadEnv(
  process.env.NODE_ENV || 'development',
  envDir,
  ['PUBLIC_', 'HOST', 'PORT', 'FRONTEND_PORT']
);

export default defineConfig({
  integrations: [react()],
  i18n: {
    locales: ['es', 'qu'],
    defaultLocale: 'es',
    routing: { prefixDefaultLocale: false },
  },
  vite: { envDir, plugins: [tailwindcss()] },
  output: 'static',
  site: process.env.PUBLIC_SITE_URL || env.PUBLIC_SITE_URL || 'http://localhost:3002',
  server: {
    host: process.env.HOST || env.HOST || '0.0.0.0',
    port: Number(process.env.FRONTEND_PORT || env.FRONTEND_PORT || process.env.PORT || env.PORT) || 3002,
  },
});
