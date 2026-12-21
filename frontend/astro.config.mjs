import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import {AstroPWAIntegration} from '@vite-pwa/astro';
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
  integrations: [react(),AstroPWAIntegration({
    strategies:'buildSW',filename:'sw.js',injectRegister:false,registerType:'prompt',
    manifest:{id:'/',name:'Documenta IA',short_name:'Documenta IA',description:'Tus documentos. Tu control.',lang:'es',start_url:'/',scope:'/',display:'standalone',theme_color:'#000000',background_color:'#ffffff',
      icons:[{src:'/icons/pwa-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/icons/pwa-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/icons/pwa-maskable.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]},
    buildSW:{swSrc:'src/sw.js',globPatterns:['_astro/**/*.{js,mjs,css,woff,woff2,png,webp,svg,jpg,jpeg,avif}','offline/index.html','offline-bear.png','brand-mark*.svg','icons/*.png']},
    maximumFileSizeToCacheInBytes:6*1024*1024,
    devOptions:{enabled:false},
  })],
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
