import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: false,
      },
    },
    watch: {
      // 避开被 Office 等程序锁定的临时文件与后端目录，防止 Windows 下文件监听崩溃。
      ignored: ['**/docs/**', '**/*.tmp', '**/backend/**'],
    },
  },
});
