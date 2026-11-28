import demo from '../../src/shared/demo-accounts.json'
import { checkMoney } from '../shared/moneyCheck'
import * as repo from '../shared/repo'

// B4.12: reads every demo user's wallet, ledger, orders and funds and prints any inconsistency (infra/check-money.sh)
const users = process.argv.slice(2).length ? process.argv.slice(2) : demo.accounts.map((a) => a.username)
let total = 0
for (const userId of users) {
  const [profile, ledger, orders, funds] = await Promise.all([
    repo.getStoredProfile(userId),
    repo.listLedger(userId),
    repo.listOrders(userId),
    repo.listFunds(userId),
  ])
  const withContribs = await Promise.all(funds.map(async (fund) => ({ fund, contributions: await repo.listContributions(fund.id) })))
  const problems = checkMoney({ userId, walletBalance: profile.walletBalance, ledger, orders, funds: withContribs })
  total += problems.length
  console.log(`${problems.length ? '✗' : '✓'} ${userId}: ${ledger.length} ledger rows, ${orders.length} orders, ${funds.length} funds`)
  for (const p of problems) console.log(`    ${p}`)
}
console.log(total ? `${total} problem(s)` : 'Money adds up')
process.exit(total ? 1 : 0)
