import { defineConfig } from 'vite';

export default defineConfig({
    build: {
        cssTarget: ['chrome80', 'safari13'],
    },
});