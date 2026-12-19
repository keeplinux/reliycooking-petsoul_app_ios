import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json' with { type: 'json' }
import { resolve } from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: process.env.SILIFIELD_NATIVE_HOME === '1'
    ? {
        rollupOptions: {
          input: {
            home: resolve(process.cwd(), 'native-home.html'),
            studio: resolve(process.cwd(), 'native-studio.html'),
            waterPreview: resolve(process.cwd(), 'native-water-preview.html'),
          },
        },
      }
    : undefined,
  // 首次进入模拟配网时不因按需发现二维码生成器而整页刷新。
  optimizeDeps: { include: ['qrcode'] },
  define: {
    // 构建期注入 APP 版本号（package.json），设置页「关于」展示 + 更新流程使用
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
})
