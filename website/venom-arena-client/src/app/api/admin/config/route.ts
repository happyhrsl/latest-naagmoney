import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { seedGameConfig } from '@/lib/game-config-db'
import { getSession } from '@/lib/auth'
import { logAdminAction } from '@/lib/audit'

// SECOND-AUDIT #12: the GET used to re-check + re-seed on EVERY request
// (a write on a read path — two concurrent cold GETs could both seed).
// Seed once per process instead: after the first successful seed the table
// is populated for the process lifetime (rows never disappear in prod).
let _configSeedDone = false;

/**
 * GET /api/admin/config
 * Returns all GameConfig rows. If the table is empty, seeds defaults first
 * (once per process — see _configSeedDone above).
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== 'admin') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }
  let rows = await db.gameConfig.findMany({ orderBy: { order: 'asc' } })

  if (rows.length === 0 && !_configSeedDone) {
    _configSeedDone = true; // set BEFORE awaiting: concurrent GETs won't both seed
    await seedGameConfig()
    rows = await db.gameConfig.findMany({ orderBy: { order: 'asc' } })
  }

  // Parse the JSON value back to native types for the response
  const parsed = rows.map((r) => {
    let parsedValue: unknown
    try {
      parsedValue = JSON.parse(r.value)
    } catch {
      parsedValue = r.value
    }
    return {
      id: r.id,
      key: r.key,
      value: parsedValue,
      label: r.label,
      category: r.category,
      order: r.order,
      type: r.type,
      updatedAt: r.updatedAt,
    }
  })

  return NextResponse.json(parsed)
}

/**
 * PUT /api/admin/config
 * Body: { updates: { key: string, value: any }[] }
 * Updates the given config keys with new values. Returns all configs after update.
 */
export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== 'admin') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({ updates: [] }))
  const updates: { key: string; value: unknown }[] = body.updates ?? []

  if (!Array.isArray(updates)) {
    return NextResponse.json({ error: 'updates must be an array' }, { status: 400 })
  }

  for (const u of updates) {
    if (!u.key) continue
    await db.gameConfig.update({
      where: { key: u.key },
      data: { value: JSON.stringify(u.value) },
    })
  }

  // X11: audit trail — log which keys changed (values may be bulky; log keys + values)
  const valid = updates.filter((u) => u.key)
  if (valid.length > 0) {
    await logAdminAction(session, 'config_update', 'config', valid.map((u) => u.key).join(','), {
      updates: valid.map((u) => ({ key: u.key, value: u.value })),
    })
  }

  // Return the full updated list
  const rows = await db.gameConfig.findMany({ orderBy: { order: 'asc' } })
  const parsed = rows.map((r) => {
    let parsedValue: unknown
    try {
      parsedValue = JSON.parse(r.value)
    } catch {
      parsedValue = r.value
    }
    return {
      id: r.id,
      key: r.key,
      value: parsedValue,
      label: r.label,
      category: r.category,
      order: r.order,
      type: r.type,
      updatedAt: r.updatedAt,
    }
  })

  return NextResponse.json(parsed)
}
