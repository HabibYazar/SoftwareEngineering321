import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:8080' } },
  // Takvim ve bayraklar tembel yüklenir. Geliştirme sunucusu bunları ilk açılışta keşfederse sayfayı yeniden
  // yükler ve bellekteki oturum kapanır; önceden optimize edilmeleri bunu önler.
  optimizeDeps: { include: ['react-day-picker', 'react-day-picker/locale', 'country-flag-icons'] },
})
