import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { webLicensesGuard } from '../../scripts/licenses/web.mjs'

export default defineConfig({
  plugins: [vue(), tailwindcss(), webLicensesGuard('ki')],
})
