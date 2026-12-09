import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

function createPrismaClient(): PrismaClient {
  // CRITICAL: Prisma's default interactive transaction timeout is 5s. With
  // the VPS in Nuremberg and the DB in Supabase Tokyo (~250ms round-trip per
  // query), multi-query transactions routinely exceed 5s and fail with P2028
  // "Transaction already closed" — affecting clan deposits, daily rewards,
  // match settlement, tournament payouts, etc.
  //
  // Setting transactionOptions here makes 30s the DEFAULT for every
  // db.$transaction() call across the codebase — no per-call changes needed,
  // no type errors, no helper wrappers. Same fix as commit 75c3ae4 (which
  // patched match-result-processor.ts inline) but applied globally.
  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query'] : [],
    transactionOptions: {
      maxWait: 10_000,
      timeout: 30_000,
      isolationLevel: 'ReadCommitted',
    },
  })
}

export const db =
  globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = db
}
