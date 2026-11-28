import { TABLE_NAME } from '../shared/db'
import { SEEDED_USERS } from './personas'
import { resetUser, seedCatalog } from './seed'

// node dist/seed-cli.mjs [users…]   (run by infra/seed.sh; no users = the catalog + all three demo accounts)
const users = process.argv.slice(2).length ? process.argv.slice(2) : [...SEEDED_USERS]

console.log(`▸ seeding table ${TABLE_NAME}`)
const cat = await seedCatalog()
console.log(`  catalog: ${cat.written} products (${cat.deleted} stale removed)`)
for (const u of users) {
  const r = await resetUser(u)
  console.log(`  ${u}: ${r.written} items written, ${r.deleted} old items removed`)
}
console.log('Done.')
