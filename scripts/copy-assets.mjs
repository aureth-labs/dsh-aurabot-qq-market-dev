import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'

const canvas = 'vendor/canvas/'
const combine = async (paths) =>
  (await Promise.all(paths.map(path => readFile(canvas + path, 'utf8')))).join('\n')

await mkdir('lib/landing', { recursive: true })
for (const name of ['index.html', 'market.css', 'market-details.css', 'canvas.css', 'motion.css']) {
  await copyFile('src/landing/' + name, 'lib/landing/' + name)
}
await writeFile('lib/landing/console.css', await combine([
  'appearance.css', 'affectui/components.css', 'affectui/segments.css', 'theme.css', 'market.css',
]))
await build({
  entryPoints: [canvas + 'entry.ts'],
  outfile: 'lib/landing/canvas.js',
  platform: 'neutral',
  format: 'esm',
  bundle: true,
  jsx: 'automatic',
  external: ['react', 'react/jsx-runtime', '@number-flow/react'],
})
const notices = await readFile('node_modules/@number-flow/react/LICENSE.md', 'utf8') + '\n' + await combine(['LICENSE', 'affectui/LICENSE', 'openaffectui/LICENSE', 'react-bits/LICENSE.md'])
await build({
  entryPoints: ['lib/landing/client.js'],
  outfile: 'lib/landing/market.js',
  bundle: true,
  minify: true,
  target: 'es2022',
  banner: { js: '/*!\n' + notices + '\n*/' },
  define: { 'process.env.NODE_ENV': '"production"' },
})
