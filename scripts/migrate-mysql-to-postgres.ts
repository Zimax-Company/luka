/**
 * One-off data copy: legacy MySQL  ->  Postgres (Prisma Postgres).
 *
 *   MYSQL_URL=mysql://user:pass@host:3306/db \
 *   DATABASE_URL=postgresql://...            \
 *   npm run db:migrate:from-mysql -- [--dry-run] [--allow-nonempty]
 *
 * Both URLs are also read from .env if not set in the environment.
 *
 * Prerequisite: the Postgres schema exists (`npx prisma migrate deploy`).
 *
 * How it works
 * - Tables/columns come from the Prisma schema (DMMF), so @map'd names, enums,
 *   booleans, DATE vs DATETIME and decimals are all converted per field type.
 * - Models are copied parent-first. Rows whose required parent is missing in the
 *   source (orphans MySQL let through) are skipped; dangling optional FKs are
 *   nulled. Both are reported.
 * - Self-relations (User.admin) are inserted as null, then patched afterwards.
 * - createMany(skipDuplicates) makes re-runs idempotent.
 * - Ends with a per-table row-count + amount-sum comparison.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import mysql from 'mysql2/promise';

try {
  process.loadEnvFile?.('.env');
} catch {
  /* no .env — rely on the environment */
}

const DRY_RUN = process.argv.includes('--dry-run');
const ALLOW_NONEMPTY = process.argv.includes('--allow-nonempty');
const BATCH = 500;

// Parent-first so foreign keys are always satisfied.
const ORDER = [
  'Customer',
  'User',
  'SubscriptionEvent',
  'AuditLog',
  'Account',
  'AccountAccess',
  'Notification',
  'Category',
  'Entry',
  'EntryItem',
  'CategoryItem',
  'Transfer',
  'RecurringTemplate',
  'DraftEntry',
  'Order',
  'Cost',
  'BackofficeUser',
  'ReminderLog',
  'DeviceToken',
];

type Field = Prisma.DMMF.Field;
type Model = Prisma.DMMF.Model;

const models = new Map<string, Model>(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const missingFromOrder = [...models.keys()].filter((m) => !ORDER.includes(m));
if (missingFromOrder.length) {
  throw new Error(`Add these models to ORDER in the script: ${missingFromOrder.join(', ')}`);
}

const tableOf = (m: Model) => m.dbName ?? m.name;
const colOf = (f: Field) => f.dbName ?? f.name;
const delegate = (prisma: PrismaClient, m: Model) =>
  (prisma as unknown as Record<string, any>)[m.name[0].toLowerCase() + m.name.slice(1)];

function convert(f: Field, v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (f.kind === 'enum') return String(v);
  switch (f.type) {
    case 'Boolean':
      if (Buffer.isBuffer(v)) return v[0] === 1; // BIT(1)
      return Boolean(Number(v)); // TINYINT(1)
    case 'Int':
    case 'Float':
      return Number(v);
    case 'Decimal':
      return String(v); // keep exact precision
    case 'DateTime': {
      // dateStrings:true → 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM:SS[.fff]'.
      // Prisma wrote these in UTC, so read them back as UTC.
      const s = String(v);
      if (s.startsWith('0000-00-00')) return null;
      return new Date(s.length === 10 ? `${s}T00:00:00.000Z` : `${s.replace(' ', 'T')}Z`);
    }
    case 'String':
      return Buffer.isBuffer(v) ? v.toString('utf8') : String(v);
    default:
      return v;
  }
}

async function main() {
  const mysqlUrl = process.env.MYSQL_URL;
  if (!mysqlUrl) throw new Error('MYSQL_URL is not set');
  if (!process.env.DATABASE_URL?.startsWith('postgres')) {
    throw new Error('DATABASE_URL must point at the target Postgres database');
  }

  const src = await mysql.createConnection({
    uri: mysqlUrl,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
  const prisma = new PrismaClient();
  const host = (u: string) => u.split('@')[1]?.split('?')[0] ?? '?';
  console.log(`Source: mysql://…@${host(mysqlUrl)}`);
  console.log(`Target: postgres://…@${host(process.env.DATABASE_URL)}`);
  if (DRY_RUN) console.log('DRY RUN — nothing will be written\n');

  // Safety: refuse to merge into a database that already has data.
  if (!ALLOW_NONEMPTY && !DRY_RUN) {
    for (const name of ORDER) {
      const n = await delegate(prisma, models.get(name)!).count();
      if (n > 0) {
        throw new Error(
          `Target table ${tableOf(models.get(name)!)} already has ${n} rows. ` +
            'Re-run with --allow-nonempty to resume/merge (duplicates are skipped).',
        );
      }
    }
  }

  const srcTables = new Set(
    ((await src.query('SHOW TABLES'))[0] as Record<string, string>[]).map((r) => Object.values(r)[0]),
  );

  // ids present per model (source rows we accepted), for FK checks.
  const ids = new Map<string, Set<string>>();
  const report: Array<Record<string, string | number>> = [];
  const deferredSelf: Array<{ model: Model; fk: string; rows: Array<{ id: string; ref: string }> }> = [];

  for (const name of ORDER) {
    const model = models.get(name)!;
    const table = tableOf(model);
    const scalars = model.fields.filter((f) => f.kind === 'scalar' || f.kind === 'enum');
    const relations = model.fields.filter((f) => f.kind === 'object' && f.relationFromFields?.length);

    if (!srcTables.has(table)) {
      console.log(`- ${table}: not in source, skipped`);
      report.push({ table, source: 0, copied: 0, orphansSkipped: 0, fksNulled: 0 });
      ids.set(name, new Set());
      continue;
    }

    const [rows] = (await src.query(`SELECT * FROM \`${table}\``)) as [Record<string, unknown>[], unknown];
    const srcCols = rows.length ? new Set(Object.keys(rows[0])) : new Set<string>();
    const pk = model.fields.find((f) => f.isId)!;
    const accepted = new Set<string>();
    const out: Record<string, unknown>[] = [];
    const selfRefs: Array<{ id: string; ref: string }> = [];
    let orphans = 0;
    let nulled = 0;

    for (const row of rows) {
      const data: Record<string, unknown> = {};
      for (const f of scalars) {
        if (!srcCols.has(colOf(f))) continue; // column added after this DB was created → default
        data[f.name] = convert(f, row[colOf(f)]);
      }

      let skip = false;
      for (const rel of relations) {
        const fk = rel.relationFromFields![0];
        const ref = data[fk] as string | null | undefined;
        if (ref == null) continue;
        const required = model.fields.find((f) => f.name === fk)!.isRequired;
        if (rel.type === name) {
          // self-relation: insert null now, patch once all rows exist
          selfRefs.push({ id: String(data[pk.name]), ref });
          data[fk] = null;
          continue;
        }
        if (ids.get(rel.type)?.has(ref)) continue;
        if (required) {
          skip = true;
          console.warn(`  ! ${table} ${data[pk.name]}: ${fk}=${ref} has no ${rel.type} — row skipped`);
        } else {
          data[fk] = null;
          nulled++;
          console.warn(`  ! ${table} ${data[pk.name]}: ${fk}=${ref} has no ${rel.type} — set to null`);
        }
      }
      if (skip) {
        orphans++;
        continue;
      }
      accepted.add(String(data[pk.name]));
      out.push(data);
    }

    if (!DRY_RUN) {
      for (let i = 0; i < out.length; i += BATCH) {
        await delegate(prisma, model).createMany({ data: out.slice(i, i + BATCH), skipDuplicates: true });
      }
    }
    if (selfRefs.length) {
      const fk = relations.find((r) => r.type === name)!.relationFromFields![0];
      deferredSelf.push({ model, fk, rows: selfRefs.filter((r) => accepted.has(r.ref)) });
    }

    ids.set(name, accepted);
    console.log(`- ${table}: ${rows.length} read, ${out.length} copied`);
    report.push({ table, source: rows.length, copied: out.length, orphansSkipped: orphans, fksNulled: nulled });
  }

  // Patch self-relations (e.g. users.admin_id).
  for (const { model, fk, rows } of deferredSelf) {
    if (!DRY_RUN) {
      for (const r of rows) {
        await delegate(prisma, model).update({ where: { id: r.id }, data: { [fk]: r.ref } });
      }
    }
    console.log(`- ${tableOf(model)}.${fk}: ${rows.length} self-references restored`);
  }

  // Verify: row counts and money totals, source vs target.
  console.log('\nVerification');
  const money = model2money();
  for (const r of report) {
    const model = [...models.values()].find((m) => tableOf(m) === r.table)!;
    r.target = DRY_RUN ? '-' : await delegate(prisma, model).count();
    const col = money[model.name];
    if (col && srcTables.has(r.table as string)) {
      const [[s]] = (await src.query(`SELECT COALESCE(SUM(\`${col.db}\`),0) AS s FROM \`${r.table}\``)) as any;
      r.srcSum = String(s.s);
      if (!DRY_RUN) {
        const agg = await delegate(prisma, model).aggregate({ _sum: { [col.field]: true } });
        r.targetSum = String(agg._sum[col.field] ?? 0);
      }
    }
  }
  console.table(report);

  const bad = report.filter(
    (r) =>
      !DRY_RUN &&
      (Number(r.target) < Number(r.copied) ||
        (r.srcSum !== undefined && Number(r.orphansSkipped) === 0 && Number(r.srcSum) !== Number(r.targetSum))),
  );
  if (bad.length) {
    console.error(`\n✗ Mismatch in: ${bad.map((r) => r.table).join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log(DRY_RUN ? '\nDry run complete.' : '\n✓ Copy complete and verified.');
  }

  await src.end();
  await prisma.$disconnect();
}

// Decimal "amount" column per model, used as a checksum.
function model2money(): Record<string, { field: string; db: string }> {
  const res: Record<string, { field: string; db: string }> = {};
  for (const m of models.values()) {
    const f = m.fields.find((x) => x.name === 'amount' && x.type === 'Decimal');
    if (f) res[m.name] = { field: f.name, db: colOf(f) };
  }
  return res;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
