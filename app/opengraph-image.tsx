import { OG_SIZE, renderOgImage } from '@/lib/og'

export const alt = 'Steel plant energy on Basekick: a real plant metered every 15 minutes through 2018, replayed on this day from Arc.'
export const size = OG_SIZE
export const contentType = 'image/png'

export default function OpengraphImage() {
  return renderOgImage()
}
