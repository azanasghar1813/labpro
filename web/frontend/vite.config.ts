import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), {
    name: 'offline-route-list',
    generateBundle(_,bundle) {
      const chunks = Object.keys(bundle).filter(name=>name.startsWith('assets/') && /[.](js|css)$/.test(name));
      this.emitFile({type:'asset',fileName:'offline-routes.json',source:JSON.stringify(chunks)});
    },
  }],
  server: { port: 5173 },
  preview: { port: 4173 },
});
