import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Workers are loaded on demand: prebundle their dependencies before the first import.
  // A test server must not race the user's development server over the same cache.
  cacheDir: process.env.ALP_DEV_SERVER === '1' ? 'node_modules/.vite-p1-tests' : 'node_modules/.vite',
  optimizeDeps: { include: ['react', 'react-dom/client', 'react/jsx-runtime', 'clipper2-ts', 'delaunator', 'robust-predicates'] },
  base: './',
  server: { host: '127.0.0.1' },
  build: { target: 'es2022' },
})
