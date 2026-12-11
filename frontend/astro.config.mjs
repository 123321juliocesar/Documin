import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';

const envDir = fileURLToPath(new URL('../', import.meta.url));
const env = loadEnv(
  process.env.NODE_ENV || 'development',
  envDir,
  ''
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
  site: env.PUBLIC_SITE_URL || 'http://localhost:3002',
  server: {
    host: env.HOST || '0.0.0.0',
    port: Number(env.FRONTEND_PORT || env.PORT) || 3002,
  },
});
