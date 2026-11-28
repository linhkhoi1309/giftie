// Bundles each Lambda into dist/<name>/index.mjs (+ a zip when `zip` is available, i.e. in CloudShell).
// The AWS SDK v3 ships with the Node 22 Lambda runtime, so it stays external.
import { build } from 'esbuild'
import { execSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'

export const functions = ['api', 'agent', 'worker']

const only = process.argv[2]

// node build.mjs seed: the seed CLI (infra/seed.sh), run with node in CloudShell, not deployed
if (only === 'seed') {
  await build({
    entryPoints: ['seed/cli.ts'],
    outfile: 'dist/seed-cli.mjs',
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    external: ['@aws-sdk/*'],
  })
  console.log('built seed-cli')
  process.exit(0)
}

for (const name of functions.filter((f) => !only || f === only)) {
  const outdir = `dist/${name}`
  rmSync(outdir, { recursive: true, force: true })
  await build({
    entryPoints: [`${name}/handler.ts`],
    outfile: `${outdir}/index.mjs`,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    external: ['@aws-sdk/*'],
    // Some bundled CommonJS deps call require(); give ESM output a require().
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    minify: true,
    sourcemap: false,
  })
  if (existsSync('/usr/bin/zip')) execSync(`cd ${outdir} && zip -q -r ../${name}.zip .`)
  console.log(`built ${name}`)
}
