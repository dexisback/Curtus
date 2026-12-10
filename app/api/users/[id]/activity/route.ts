import { NextResponse } from 'next/server';
import { requireApiSession, withApi } from '@/lib/api-session';
import { prisma } from '@/lib/db';
import {
  addDays,
  fromDbDate,
  getStudyDate,
  toDbDate,
} from '@/shared/study-day';

type Params = { params: Promise<{ id: string }> };

export const GET = withApi(async (_request: Request, { params }: Params) => {
  await requireApiSession();
  const { id: userId } = await params;

  const today = getStudyDate(new Date());
  const first = addDays(today, -34);

  const rows = await prisma.dailyStats.findMany({
    where: {
      userId,
      studyDate: { gte: toDbDate(first), lte: toDbDate(today) },
    },
    select: { studyDate: true, totalSeconds: true },
  });

  const byDate = new Map(
    rows.map((row) => [fromDbDate(row.studyDate!), row.totalSeconds]),
  );
  const days = Array.from({ length: 35 }, (_, index) => {
    const date = addDays(first, index);
    return { date, totalSeconds: byDate.get(date) ?? 0 };
  });

  return NextResponse.json({ days });
});
