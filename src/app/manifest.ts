import type { MetadataRoute } from 'next'
import { TOKEN_HEX } from '@/lib/token-hex'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Food Planner',
    short_name: 'Food Planner',
    description: 'Plan a week of meals at home.',
    start_url: '/',
    display: 'standalone',
    background_color: TOKEN_HEX.background,
    theme_color: TOKEN_HEX.card,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
