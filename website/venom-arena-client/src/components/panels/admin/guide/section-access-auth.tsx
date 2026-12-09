'use client';

import { SubHeading, Bullet, EndpointTable } from './_helpers';

export function SectionAccessAuth() {
  return (
    <div className="space-y-1">
      <SubHeading>How Admin Role Works</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          The admin role is stored in the <code className="text-[11px] font-mono text-emerald-400/80 bg-emerald-500/10 px-1 rounded">Player.role</code> field in the database.
        </Bullet>
        <Bullet>
          Accepted values: <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">USER</code>, <code className="text-[11px] font-mono text-amber-400/80 bg-amber-500/10 px-1 rounded">ADMIN</code>.
        </Bullet>
        <Bullet>
          On login, the JWT token includes the role claim. Every admin API route verifies the JWT and checks <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">role === 'ADMIN'</code>.
        </Bullet>
        <Bullet>
          The token is stored in an httpOnly cookie — it cannot be tampered with client-side.
        </Bullet>
      </ul>

      <SubHeading>How to Promote a Player to Admin</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Only an <em>existing admin</em> can promote another player — and there is <strong className="text-amber-400">no UI control or API endpoint for role changes</strong>. The Players tab shows a read-only role badge.
        </Bullet>
        <Bullet>
          Update the player&apos;s <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">role</code> field to <code className="text-[11px] font-mono text-emerald-400/80 bg-emerald-500/10 px-1 rounded">ADMIN</code> in the database (Prisma). The change takes effect on their next login/session mint.
        </Bullet>
      </ul>

      <SubHeading>How to Revoke Admin Access</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Set the <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">role</code> field back to <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">USER</code> in the database (no endpoint exists for this).
        </Bullet>
        <Bullet>
          To force-invalidate their session immediately, also increment their <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">tokenVersion</code> — their current JWT fails verification on the next request.
        </Bullet>
      </ul>

      <SubHeading>Admin API Endpoints</SubHeading>
      <EndpointTable
        rows={[
          { method: 'GET', path: '/api/admin/search-players', desc: 'List/search players' },
          { method: 'GET', path: '/api/admin/players/[userTag]', desc: 'Player detail with stats' },
          { method: 'POST', path: '/api/admin/modify-chips', desc: 'Adjust player chips' },
          { method: 'POST', path: '/api/admin/ban', desc: 'Ban / unban a player' },
          { method: 'POST', path: '/api/admin/verify-email', desc: 'Manually verify a player\u2019s email' },
          { method: 'GET', path: '/api/admin/clans', desc: 'List/search clans' },
          { method: 'POST', path: '/api/admin/clans', desc: 'Clan actions: disband, edit, setLevel, setXp, setChips, setTotalDep, members, kick, promote' },
          { method: 'GET', path: '/api/clips/admin', desc: 'List clips for moderation' },
          { method: 'POST', path: '/api/clips/admin', desc: 'Approve / reject / feature a clip' },
          { method: 'GET', path: '/api/admin/economy', desc: 'Economy views + pass/ticket status' },
          { method: 'POST', path: '/api/admin/economy', desc: 'Economy actions: grant_pass, revoke_pass, set_tickets, clear_ad_unlock, cyber_*, claims_*, force_wallet_reset' },
          { method: 'GET', path: '/api/admin/audit-logs', desc: 'Admin audit log (Audit tab)' },
          { method: 'POST', path: '/api/admin/championship/finalize', desc: 'Finalize championship year' },
          { method: 'GET', path: '/api/admin/config', desc: 'Read game configuration' },
          { method: 'PUT', path: '/api/admin/config', desc: 'Update game configuration' },
        ]}
      />
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          There is <strong className="text-amber-400">no</strong> <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">/api/admin/matches</code> or <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">/api/admin/stats</code> endpoint — match history lives in each player&apos;s detail panel, platform stats on the Overview tab.
        </Bullet>
      </ul>
    </div>
  );
}