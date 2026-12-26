import { createPrismaClient } from './prismaClient';

const prisma = createPrismaClient();

export type AiKind = 'RECEIPT' | 'QUICK_ADD';

// Per-user daily caps. The Gemini free tier is a small quota shared by the whole
// app, so keep these low; raise them (AI_DAILY_LIMIT_*) on a paid key.
const LIMITS: Record<AiKind, number> = {
  RECEIPT: Number(process.env.AI_DAILY_LIMIT_RECEIPT) || 10,
  QUICK_ADD: Number(process.env.AI_DAILY_LIMIT_QUICK_ADD) || 20,
};

function lagosDay(): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
}

/** Count one AI call; returns false (and counts nothing) when the user is over today's cap. */
export async function takeAiCall(userId: string, kind: AiKind): Promise<boolean> {
  const day = lagosDay();
  const row = await prisma.aiUsage.upsert({
    where: { uniq_ai_usage_user_day_kind: { userId, day, kind } },
    create: { userId, day, kind, count: 1 },
    update: { count: { increment: 1 } },
  });
  if (row.count > LIMITS[kind]) {
    await prisma.aiUsage.update({ where: { id: row.id }, data: { count: { decrement: 1 } } });
    return false;
  }
  return true;
}

/** Give a call back when the AI request itself failed, so it doesn't use up the cap. */
export async function refundAiCall(userId: string, kind: AiKind): Promise<void> {
  await prisma.aiUsage
    .updateMany({ where: { userId, day: lagosDay(), kind, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
    .catch(() => undefined);
}
