/**
 * One-time cleanup: delete all runner-up (placement=2) medals from the DB.
 * Run with: tsx src/scripts/cleanup-runner-up-medals.ts
 */
import { prisma } from '../lib/prisma'

async function main() {
  // Preview first
  const count = await prisma.medal.count({ where: { placement: 2 } })
  console.log(`Found ${count} runner-up medals (placement=2) to delete.`)

  if (count === 0) {
    console.log('Nothing to do.')
    return
  }

  const result = await prisma.medal.deleteMany({ where: { placement: 2 } })
  console.log(`✓ Deleted ${result.count} runner-up medals.`)
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())
