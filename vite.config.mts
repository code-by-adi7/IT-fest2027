import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    assetsDir: 'admin/assets',
    rollupOptions: {
      input: { main: 'index.html', admin: 'admin/index.html' },
    },
  },
});
