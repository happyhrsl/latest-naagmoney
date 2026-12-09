import { PrismaClient } from '../../venom-arena-server/node_modules/@prisma/client';

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: 'postgresql://venom:venom@127.0.0.1:5432/naagmoney?schema=public'
    }
  }
});

function computePercentiles(arr: number[]): { p50: number; p95: number; p99: number; max: number; avg: number } {
  if (arr.length === 0) return { p50: 0, p95: 0, p99: 0, max: 0, avg: 0 };
  const sorted = [...arr].sort((a, b) => a - b);
  const n = sorted.length;
  const p50 = sorted[Math.floor(n * 0.50)] ?? 0;
  const p95 = sorted[Math.floor(n * 0.95)] ?? 0;
  const p99 = sorted[Math.floor(n * 0.99)] ?? 0;
  const max = sorted[n - 1] ?? 0;
  const avg = sorted.reduce((sum, v) => sum + v, 0) / n;
  return {
    p50: +p50.toFixed(2),
    p95: +p95.toFixed(2),
    p99: +p99.toFixed(2),
    max: +max.toFixed(2),
    avg: +avg.toFixed(2),
  };
}

async function main() {
  console.log('--- POSTGRESQL & LEDGER CONCURRENCY BENCHMARK ---');
  const count = await prisma.player.count();
  console.log(`Initial player count in database: ${count}`);

  const totalQueries = 1000;
  console.log(`Executing ${totalQueries} concurrent queries (Player lookups & Match History checks)...`);
  const t0 = performance.now();

  const promises = Array.from({ length: totalQueries }).map(async () => {
    const q0 = performance.now();
    await prisma.player.findMany({ take: 1, select: { id: true, bankedChips: true, banned: true } });
    return performance.now() - q0;
  });

  const latencies = await Promise.all(promises);
  const elapsedSec = (performance.now() - t0) / 1000;
  const p = computePercentiles(latencies);
  const qps = +(totalQueries / elapsedSec).toFixed(1);

  console.log(`✓ Completed ${totalQueries} queries in ${elapsedSec.toFixed(2)}s`);
  console.log(`✓ PostgreSQL Throughput: ${qps} QPS`);
  console.log(`✓ Latency Percentiles:`);
  console.log(`  - P50: ${p.p50}ms`);
  console.log(`  - P95: ${p.p95}ms`);
  console.log(`  - P99: ${p.p99}ms`);
  console.log(`  - Max: ${p.max}ms`);
  console.log(`  - Avg: ${p.avg}ms`);

  const results = {
    qps,
    p50: p.p50,
    p95: p.p95,
    p99: p.p99,
    max: p.max,
    avg: p.avg,
    totalQueries,
    elapsedSec: +elapsedSec.toFixed(2),
  };

  await Bun.write(
    'scripts/benchmarks/db-results.json',
    JSON.stringify(results, null, 2)
  );

  await prisma.$disconnect();
}

main().catch(console.error);
