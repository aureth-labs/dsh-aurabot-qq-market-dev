import { copyFile, mkdir } from 'node:fs/promises'
import { build } from 'esbuild'

await mkdir('lib/landing', { recursive: true })
for (const name of ['index.html', 'market.css']) {
  await copyFile('src/landing/' + name, 'lib/landing/' + name)
}
await build({
  entryPoints: ['src/landing/client.tsx'],
  outfile: 'lib/landing/market.js',
  bundle: true,
  minify: true,
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
})
