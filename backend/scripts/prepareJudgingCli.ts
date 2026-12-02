import demo from '../../src/shared/demo-accounts.json'
import { TABLE_NAME, batchWrite, pk, queryPartition, updateItem } from '../shared/db'
import { memberKey, partnerKey } from '../shared/partners'

// node dist/prepare-cli.mjs <old usernames…>   (run by infra/prepare-judging.sh, after its safety snapshot)
// Leaves the data a judge sees tidy: the given leftover accounts' data and shop memberships are removed, every demo
// shop's owner is its judge login (src/shared/demo-accounts.json), and the audit log starts empty.
const old = process.argv.slice(2)
console.log(`▸ preparing table ${TABLE_NAME} for judging`)

for (const u of old) {
  const items = await queryPartition(pk.user(u))
  await batchWrite([], [...items, memberKey(u)])
  console.log(`  ${u}: ${items.length} items and its shop membership removed`)
}

for (const p of demo.partners) {
  await updateItem(partnerKey(p.partnerId), { ownerEmail: p.username }, { condition: 'attribute_exists(pk)' })
  console.log(`  ${p.partnerId}: owner is ${p.username}`)
}

const audit = await queryPartition(pk.audit)
await batchWrite([], audit)
console.log(`  audit log: ${audit.length} entries cleared`)
console.log('Done.')
