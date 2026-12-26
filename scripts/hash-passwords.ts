/**
 * One-off: replace every plaintext user password with a salted scrypt hash.
 * Safe to re-run: rows that are already hashed are skipped. Users keep their
 * current passwords; only the stored form changes.
 *
 *   DATABASE_URL=... npx tsx scripts/hash-passwords.ts           # dry run
 *   DATABASE_URL=... npx tsx scripts/hash-passwords.ts --apply   # write
 */
import { PrismaClient } from '@prisma/client';
import { hashPassword, isHashed } from '../src/lib/password';

async function main() {
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaClient();
  try {
    const users = await prisma.user.findMany({ select: { id: true, password: true } });
    const plain = users.filter(u => !isHashed(u.password));
    console.log(`${users.length} users, ${users.length - plain.length} already hashed, ${plain.length} plaintext.`);
    if (!apply) {
      console.log('Dry run. Re-run with --apply to hash them.');
      return;
    }
    let done = 0;
    for (const u of plain) {
      // Only overwrite if the row still holds the same plaintext (no race with a login upgrade).
      const res = await prisma.user.updateMany({
        where: { id: u.id, password: u.password },
        data: { password: await hashPassword(u.password) },
      });
      done += res.count;
    }
    const left = (await prisma.user.findMany({ select: { password: true } })).filter(u => !isHashed(u.password)).length;
    console.log(`Hashed ${done}. Plaintext left: ${left}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
