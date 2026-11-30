import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';

const demo = !!process.env.VITE_DEMO;

// GitHub Pages(저장소 하위 경로)에서도 동작하도록 상대 경로로 빌드합니다.
// 체험판(VITE_DEMO=1)은 파일 하나로 묶어 따로 빌드합니다.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), ...(demo ? [viteSingleFile()] : [])],
  build: {
    chunkSizeWarningLimit: 1500,
    outDir: demo ? 'dist-demo' : 'dist',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'gas/**/*.test.ts'],
  },
});
