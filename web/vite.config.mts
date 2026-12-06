/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

// Served by Express at / (standalone) and /atlas; hashed assets live under /app/ so both paths resolve them.
export default defineConfig({
    root,
    base: '/app/',
    plugins: [react()],
    build: {
        outDir: fileURLToPath(new URL('../dist/web', import.meta.url)),
        emptyOutDir: true,
        manifest: true,
        sourcemap: false,
        target: 'es2022'
    },
    server: {
        port: 5173,
        proxy: { '/api': 'http://127.0.0.1:3000', '/atlas-account.js': 'http://127.0.0.1:3000', '/atlas-mark.svg': 'http://127.0.0.1:3000', '/atlas/terms': 'http://127.0.0.1:3000' }
    },
    test: {
        environment: 'jsdom',
        globals: true,
        setupFiles: ['./src/test-setup.ts'],
        include: ['src/**/*.test.{ts,tsx}'],
        css: { modules: { classNameStrategy: 'non-scoped' } }
    }
});
