import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  Crown,
  IndianRupee,
  Minus,
  Share2,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { PLAN_META } from '../constants/themes';
import { getTodayDateKey, isPlanActive } from '../firebase';
import {
  DailyStats,
  PaidPlanId,
  PaymentRequest,
  SupportTicket,
  UserProfile,
} from '../types';

interface AdminAnalyticsChartsProps {
  stats: DailyStats[];
  payments: PaymentRequest[];
  users: UserProfile[];
  tickets: SupportTicket[];
  nowMs: number;
}

type RangeKey = '7d' | '30d' | '90d' | '12m';

interface DailyBucket {
  key: string; // YYYY-MM-DD or YYYY-MM
  label: string; // Short axis label
  fullLabel: string; // Tooltip readable label
  visits: number;
  exports: number;
  shares: number;
  signups: number;
  revenue: number;
  orders: number;
}

interface ComparisonStat {
  current: number;
  previous: number;
  diff: number;
  pct: number | null;
  isNewSurge: boolean;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toLocalDateKey(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function toLocalMonthKey(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

function addDaysToDateKey(baseDate: Date, offsetDays: number): Date {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  d.setDate(d.getDate() + offsetDays);
  return d;
}

function formatDayShort(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return `${d} ${MONTH_SHORT[m - 1] || ''}`;
}

function formatMonthShort(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return `${MONTH_SHORT[m - 1] || ''} '${String(y).slice(-2)}`;
}

function parseFirestoreTimeMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  if (val instanceof Date) {
    return val.getTime();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        return 0;
      }
    }
    const secs = obj.seconds ?? obj._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return secs * 1000;
    }
  }
  return 0;
}

function formatInr(value: number): string {
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

function computeComparison(current: number, previous: number): ComparisonStat {
  const diff = current - previous;
  if (previous <= 0) {
    return {
      current,
      previous,
      diff,
      pct: current > 0 ? 100 : 0,
      isNewSurge: current > 0,
    };
  }
  const pct = (diff / previous) * 100;
  return {
    current,
    previous,
    diff,
    pct,
    isNewSurge: false,
  };
}

function DeltaBadge({
  comp,
  isCurrency = false,
  unit = '',
}: {
  comp: ComparisonStat;
  isCurrency?: boolean;
  unit?: string;
}) {
  const isUp = comp.diff > 0;
  const isDown = comp.diff < 0;
  const diffFormatted = isCurrency
    ? `${comp.diff >= 0 ? '+' : '-'}₹${Math.abs(Math.round(comp.diff)).toLocaleString('en-IN')}`
    : `${comp.diff >= 0 ? '+' : ''}${comp.diff.toLocaleString('en-IN')}${unit ? ` ${unit}` : ''}`;

  const pctText = comp.isNewSurge
    ? 'New'
    : comp.pct === null
    ? '0%'
    : `${comp.pct >= 0 ? '+' : ''}${comp.pct.toFixed(Math.abs(comp.pct) >= 10 ? 0 : 1)}%`;

  if (isUp) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold font-mono-tabular">
        <ArrowUpRight className="w-3 h-3 shrink-0" />
        <span>
          {diffFormatted} ({pctText} zyada)
        </span>
      </span>
    );
  }
  if (isDown) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[11px] font-semibold font-mono-tabular">
        <ArrowDownRight className="w-3 h-3 shrink-0" />
        <span>
          {diffFormatted} ({pctText} kam)
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-semibold font-mono-tabular">
      <Minus className="w-3 h-3 shrink-0" />
      <span>No change (0%)</span>
    </span>
  );
}

export const AdminAnalyticsCharts: React.FC<AdminAnalyticsChartsProps> = ({
  stats,
  payments,
  users,
  tickets,
  nowMs,
}) => {
  const [range, setRange] = useState<RangeKey>('30d');
  const [compareMode, setCompareMode] = useState<'week' | 'month'>('week');
  const [hoveredTrafficIdx, setHoveredTrafficIdx] = useState<number | null>(null);
  const [hoveredRevenueIdx, setHoveredRevenueIdx] = useState<number | null>(null);
  const [showAllDaysLog, setShowAllDaysLog] = useState(false);

  const [seriesVisible, setSeriesVisible] = useState({
    visits: true,
    exports: true,
    shares: true,
    signups: true,
  });

  const todayKey = getTodayDateKey();

  // Build maps by YYYY-MM-DD across all live collections
  const analytics = useMemo(() => {
    const nowDate = new Date();
    const statsByDay = new Map<string, { visits: number; exports: number; shares: number }>();
    for (const s of stats) {
      if (!s.dateKey) continue;
      statsByDay.set(s.dateKey, {
        visits: Number(s.visits) || 0,
        exports: Number(s.exports) || 0,
        shares: Number(s.shares) || 0,
      });
    }

    const signupsByDay = new Map<string, number>();
    let activeProCount = 0;
    let paidEverCount = 0;
    for (const u of users) {
      if (isPlanActive(u, nowMs)) {
        activeProCount += 1;
      }
      if (u.planId && u.planId !== 'free') {
        paidEverCount += 1;
      }
      const createdMs = parseFirestoreTimeMs(u.createdAt) || parseFirestoreTimeMs(u.lastLoginAt);
      if (createdMs > 0) {
        const dk = toLocalDateKey(new Date(createdMs));
        signupsByDay.set(dk, (signupsByDay.get(dk) || 0) + 1);
      }
    }

    const revenueByDay = new Map<string, { amount: number; orders: number }>();
    let totalApprovedRevenue = 0;
    let totalApprovedOrders = 0;
    let pendingRevenue = 0;
    let pendingOrders = 0;
    let rejectedOrders = 0;

    const planBreakdownMap = new Map<PaidPlanId, { count: number; amount: number }>();
    (Object.keys(PLAN_META) as PaidPlanId[]).forEach((pid) => {
      planBreakdownMap.set(pid, { count: 0, amount: 0 });
    });

    for (const p of payments) {
      const amt = Math.max(0, Number(p.amount) || 0);
      if (p.status === 'approved') {
        totalApprovedRevenue += amt;
        totalApprovedOrders += 1;
        const tsMs = parseFirestoreTimeMs(p.updatedAt) || parseFirestoreTimeMs(p.createdAt);
        if (tsMs > 0) {
          const dk = toLocalDateKey(new Date(tsMs));
          const prev = revenueByDay.get(dk) || { amount: 0, orders: 0 };
          revenueByDay.set(dk, { amount: prev.amount + amt, orders: prev.orders + 1 });
        }
        if (p.planId && planBreakdownMap.has(p.planId)) {
          const prevPlan = planBreakdownMap.get(p.planId)!;
          planBreakdownMap.set(p.planId, {
            count: prevPlan.count + 1,
            amount: prevPlan.amount + amt,
          });
        }
      } else if (p.status === 'pending') {
        pendingRevenue += amt;
        pendingOrders += 1;
      } else if (p.status === 'rejected') {
        rejectedOrders += 1;
      }
    }

    const sumWindow = (startOffsetDays: number, endOffsetDays: number) => {
      let visits = 0;
      let exports = 0;
      let shares = 0;
      let signups = 0;
      let revenue = 0;
      let orders = 0;
      for (let off = startOffsetDays; off <= endOffsetDays; off++) {
        const dk = toLocalDateKey(addDaysToDateKey(nowDate, off));
        const st = statsByDay.get(dk);
        if (st) {
          visits += st.visits;
          exports += st.exports;
          shares += st.shares;
        }
        signups += signupsByDay.get(dk) || 0;
        const rv = revenueByDay.get(dk);
        if (rv) {
          revenue += rv.amount;
          orders += rv.orders;
        }
      }
      return { visits, exports, shares, signups, revenue, orders };
    };

    const todaySummary = sumWindow(0, 0);
    const yesterdaySummary = sumWindow(-1, -1);
    const thisWeek = sumWindow(-6, 0);
    const lastWeek = sumWindow(-13, -7);
    const thisMonth = sumWindow(-29, 0);
    const lastMonth = sumWindow(-59, -30);

    const allTimeTotals = stats.reduce(
      (acc, s) => ({
        visits: acc.visits + (Number(s.visits) || 0),
        exports: acc.exports + (Number(s.exports) || 0),
        shares: acc.shares + (Number(s.shares) || 0),
      }),
      { visits: 0, exports: 0, shares: 0 }
    );

    // Build chart buckets based on selected range
    const buildDailyBuckets = (days: number): DailyBucket[] => {
      const result: DailyBucket[] = [];
      for (let off = -(days - 1); off <= 0; off++) {
        const d = addDaysToDateKey(nowDate, off);
        const key = toLocalDateKey(d);
        const st = statsByDay.get(key);
        const rv = revenueByDay.get(key);
        const su = signupsByDay.get(key) || 0;
        result.push({
          key,
          label: formatDayShort(key),
          fullLabel:
            off === 0
              ? `Today (${formatDayShort(key)})`
              : off === -1
              ? `Yesterday (${formatDayShort(key)})`
              : `${d.toLocaleDateString('en-IN', { weekday: 'short' })}, ${formatDayShort(key)}`,
          visits: st?.visits || 0,
          exports: st?.exports || 0,
          shares: st?.shares || 0,
          signups: su,
          revenue: rv?.amount || 0,
          orders: rv?.orders || 0,
        });
      }
      return result;
    };

    const buildMonthlyBuckets = (months: number): DailyBucket[] => {
      const monthMap = new Map<string, DailyBucket>();
      const orderedKeys: string[] = [];
      for (let i = -(months - 1); i <= 0; i++) {
        const d = new Date(nowDate.getFullYear(), nowDate.getMonth() + i, 1);
        const mk = toLocalMonthKey(d);
        orderedKeys.push(mk);
        monthMap.set(mk, {
          key: mk,
          label: formatMonthShort(mk),
          fullLabel: `${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`,
          visits: 0,
          exports: 0,
          shares: 0,
          signups: 0,
          revenue: 0,
          orders: 0,
        });
      }
      statsByDay.forEach((st, dk) => {
        const mk = dk.slice(0, 7);
        const b = monthMap.get(mk);
        if (b) {
          b.visits += st.visits;
          b.exports += st.exports;
          b.shares += st.shares;
        }
      });
      signupsByDay.forEach((cnt, dk) => {
        const mk = dk.slice(0, 7);
        const b = monthMap.get(mk);
        if (b) b.signups += cnt;
      });
      revenueByDay.forEach((rv, dk) => {
        const mk = dk.slice(0, 7);
        const b = monthMap.get(mk);
        if (b) {
          b.revenue += rv.amount;
          b.orders += rv.orders;
        }
      });
      return orderedKeys.map((k) => monthMap.get(k)!);
    };

    const buckets: DailyBucket[] =
      range === '7d'
        ? buildDailyBuckets(7)
        : range === '30d'
        ? buildDailyBuckets(30)
        : range === '90d'
        ? buildDailyBuckets(90)
        : buildMonthlyBuckets(12);

    // Peak highlights
    let peakVisitDay: { dateKey: string; visits: number } = { dateKey: todayKey, visits: 0 };
    statsByDay.forEach((v, k) => {
      if (v.visits > peakVisitDay.visits) {
        peakVisitDay = { dateKey: k, visits: v.visits };
      }
    });

    let bestEarningDay: { dateKey: string; amount: number; orders: number } = {
      dateKey: todayKey,
      amount: 0,
      orders: 0,
    };
    revenueByDay.forEach((v, k) => {
      if (v.amount > bestEarningDay.amount) {
        bestEarningDay = { dateKey: k, amount: v.amount, orders: v.orders };
      }
    });

    // Combined sorted daily rows for activity table (all recorded days)
    const allDateKeys = new Set<string>([
      ...statsByDay.keys(),
      ...revenueByDay.keys(),
      ...signupsByDay.keys(),
    ]);
    const tableRows = Array.from(allDateKeys)
      .sort((a, b) => b.localeCompare(a))
      .map((dk) => ({
        dateKey: dk,
        visits: statsByDay.get(dk)?.visits || 0,
        exports: statsByDay.get(dk)?.exports || 0,
        shares: statsByDay.get(dk)?.shares || 0,
        signups: signupsByDay.get(dk) || 0,
        revenue: revenueByDay.get(dk)?.amount || 0,
        orders: revenueByDay.get(dk)?.orders || 0,
      }));

    const planRows = (Object.keys(PLAN_META) as PaidPlanId[])
      .map((pid) => {
        const entry = planBreakdownMap.get(pid) || { count: 0, amount: 0 };
        return {
          planId: pid,
          label: PLAN_META[pid].label,
          count: entry.count,
          amount: entry.amount,
          sharePct: totalApprovedRevenue > 0 ? (entry.amount / totalApprovedRevenue) * 100 : 0,
        };
      })
      .sort((a, b) => b.amount - a.amount || b.count - a.count);

    const openTicketsCount = tickets.filter((t) => t.status === 'open').length;
    const avgDailyVisits7d = Math.round(thisWeek.visits / 7);
    const paidConversionPct =
      users.length > 0 ? Math.min(100, ((activeProCount || paidEverCount) / users.length) * 100) : 0;
    const decidedOrders = totalApprovedOrders + rejectedOrders;
    const approvalRatePct = decidedOrders > 0 ? (totalApprovedOrders / decidedOrders) * 100 : 100;

    return {
      todaySummary,
      yesterdaySummary,
      thisWeek,
      lastWeek,
      thisMonth,
      lastMonth,
      allTimeTotals,
      totalApprovedRevenue,
      totalApprovedOrders,
      pendingRevenue,
      pendingOrders,
      activeProCount,
      freeUsersCount: Math.max(0, users.length - activeProCount),
      paidConversionPct,
      approvalRatePct,
      avgDailyVisits7d,
      openTicketsCount,
      peakVisitDay,
      bestEarningDay,
      buckets,
      tableRows,
      planRows,
    };
  }, [stats, payments, users, tickets, nowMs, range, todayKey]);

  const weekVisitsComp = computeComparison(analytics.thisWeek.visits, analytics.lastWeek.visits);
  const monthVisitsComp = computeComparison(analytics.thisMonth.visits, analytics.lastMonth.visits);
  const weekRevenueComp = computeComparison(analytics.thisWeek.revenue, analytics.lastWeek.revenue);
  const monthRevenueComp = computeComparison(
    analytics.thisMonth.revenue,
    analytics.lastMonth.revenue
  );
  const weekExportsComp = computeComparison(
    analytics.thisWeek.exports,
    analytics.lastWeek.exports
  );
  const monthExportsComp = computeComparison(
    analytics.thisMonth.exports,
    analytics.lastMonth.exports
  );
  const weekSignupsComp = computeComparison(
    analytics.thisWeek.signups,
    analytics.lastWeek.signups
  );
  const monthSignupsComp = computeComparison(
    analytics.thisMonth.signups,
    analytics.lastMonth.signups
  );
  const todayVsYesterdayVisits = computeComparison(
    analytics.todaySummary.visits,
    analytics.yesterdaySummary.visits
  );

  // SVG Geometry Constants for Traffic Graph
  const svgW = 760;
  const svgH = 240;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const trafficMax = useMemo(() => {
    let max = 1;
    for (const b of analytics.buckets) {
      if (seriesVisible.visits && b.visits > max) max = b.visits;
      if (seriesVisible.exports && b.exports > max) max = b.exports;
      if (seriesVisible.shares && b.shares > max) max = b.shares;
      if (seriesVisible.signups && b.signups > max) max = b.signups;
    }
    return Math.ceil(max * 1.15);
  }, [analytics.buckets, seriesVisible]);

  const revenueMax = useMemo(() => {
    let max = 100;
    for (const b of analytics.buckets) {
      if (b.revenue > max) max = b.revenue;
    }
    return Math.ceil(max * 1.18);
  }, [analytics.buckets]);

  const getX = (idx: number, total: number) => {
    if (total <= 1) return padL + plotW / 2;
    return padL + (idx / (total - 1)) * plotW;
  };

  const getY = (val: number, maxVal: number) => {
    const ratio = Math.max(0, Math.min(1, val / Math.max(1, maxVal)));
    return padT + plotH - ratio * plotH;
  };

  const buildPolylinePoints = (accessor: (b: DailyBucket) => number, maxVal: number) =>
    analytics.buckets
      .map((b, i) => `${getX(i, analytics.buckets.length).toFixed(1)},${getY(accessor(b), maxVal).toFixed(1)}`)
      .join(' ');

  const buildAreaPath = (accessor: (b: DailyBucket) => number, maxVal: number) => {
    if (analytics.buckets.length === 0) return '';
    const firstX = getX(0, analytics.buckets.length).toFixed(1);
    const lastX = getX(analytics.buckets.length - 1, analytics.buckets.length).toFixed(1);
    const baseY = (padT + plotH).toFixed(1);
    const coords = analytics.buckets.map(
      (b, i) => `L ${getX(i, analytics.buckets.length).toFixed(1)} ${getY(accessor(b), maxVal).toFixed(1)}`
    );
    return `M ${firstX} ${baseY} ${coords.join(' ')} L ${lastX} ${baseY} Z`;
  };

  const rangeTotals = useMemo(() => {
    return analytics.buckets.reduce(
      (acc, b) => ({
        visits: acc.visits + b.visits,
        exports: acc.exports + b.exports,
        shares: acc.shares + b.shares,
        signups: acc.signups + b.signups,
        revenue: acc.revenue + b.revenue,
        orders: acc.orders + b.orders,
      }),
      { visits: 0, exports: 0, shares: 0, signups: 0, revenue: 0, orders: 0 }
    );
  }, [analytics.buckets]);

  const activeTrafficBucket =
    hoveredTrafficIdx !== null && analytics.buckets[hoveredTrafficIdx]
      ? analytics.buckets[hoveredTrafficIdx]
      : analytics.buckets[analytics.buckets.length - 1] || null;

  const activeRevenueBucket =
    hoveredRevenueIdx !== null && analytics.buckets[hoveredRevenueIdx]
      ? analytics.buckets[hoveredRevenueIdx]
      : analytics.buckets[analytics.buckets.length - 1] || null;

  const xTickStep =
    analytics.buckets.length <= 7
      ? 1
      : analytics.buckets.length <= 14
      ? 2
      : analytics.buckets.length <= 35
      ? 5
      : 15;

  const activeCompareItems =
    compareMode === 'week'
      ? [
          {
            title: 'Website Visits',
            currentLabel: 'Is Hafta (7 Din)',
            prevLabel: 'Pichla Hafta',
            comp: weekVisitsComp,
            isCurrency: false,
            barColor: 'bg-cyan-400',
          },
          {
            title: 'Website Earning',
            currentLabel: 'Is Hafta (7 Din)',
            prevLabel: 'Pichla Hafta',
            comp: weekRevenueComp,
            isCurrency: true,
            barColor: 'bg-emerald-400',
          },
          {
            title: 'Video / PDF Exports',
            currentLabel: 'Is Hafta (7 Din)',
            prevLabel: 'Pichla Hafta',
            comp: weekExportsComp,
            isCurrency: false,
            barColor: 'bg-rose-400',
          },
          {
            title: 'New Signups',
            currentLabel: 'Is Hafta (7 Din)',
            prevLabel: 'Pichla Hafta',
            comp: weekSignupsComp,
            isCurrency: false,
            barColor: 'bg-amber-400',
          },
        ]
      : [
          {
            title: 'Website Visits',
            currentLabel: 'Is Mahina (30 Din)',
            prevLabel: 'Pichla Mahina',
            comp: monthVisitsComp,
            isCurrency: false,
            barColor: 'bg-cyan-400',
          },
          {
            title: 'Website Earning',
            currentLabel: 'Is Mahina (30 Din)',
            prevLabel: 'Pichla Mahina',
            comp: monthRevenueComp,
            isCurrency: true,
            barColor: 'bg-emerald-400',
          },
          {
            title: 'Video / PDF Exports',
            currentLabel: 'Is Mahina (30 Din)',
            prevLabel: 'Pichla Mahina',
            comp: monthExportsComp,
            isCurrency: false,
            barColor: 'bg-rose-400',
          },
          {
            title: 'New Signups',
            currentLabel: 'Is Mahina (30 Din)',
            prevLabel: 'Pichla Mahina',
            comp: monthSignupsComp,
            isCurrency: false,
            barColor: 'bg-amber-400',
          },
        ];

  const visibleTableRows = showAllDaysLog
    ? analytics.tableRows.slice(0, 45)
    : analytics.tableRows.slice(0, 14);

  return (
    <div className="space-y-5">
      {/* 1. TOP KPI CARDS WITH LIVE GROWTH DELTAS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
        {/* Card 1: Visits */}
        <div className="p-4 sm:p-5 bg-[#131C2E] border border-slate-800/90 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-400">
              Today&apos;s Visits / Total
            </span>
            <span className="p-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-300">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono-tabular text-white">
              {analytics.todaySummary.visits.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-slate-400 font-mono-tabular">
              / {analytics.allTimeTotals.visits.toLocaleString('en-IN')} Total
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <DeltaBadge comp={todayVsYesterdayVisits} unit="vs kal" />
          </div>
        </div>

        {/* Card 2: Total & Today Earning */}
        <div className="p-4 sm:p-5 bg-[#131C2E] border border-emerald-500/25 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-300">
              Total Earning (Approved)
            </span>
            <span className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              <IndianRupee className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono-tabular text-emerald-300">
              {formatInr(analytics.totalApprovedRevenue)}
            </span>
            <span className="text-xs text-slate-400 font-mono-tabular">
              Today: {formatInr(analytics.todaySummary.revenue)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-300">
              {analytics.totalApprovedOrders} Paid Orders
            </span>
            {analytics.pendingOrders > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300">
                {formatInr(analytics.pendingRevenue)} Pending ({analytics.pendingOrders})
              </span>
            )}
          </div>
        </div>

        {/* Card 3: Weekly Visits Comparison */}
        <div className="p-4 sm:p-5 bg-[#131C2E] border border-slate-800/90 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-400">
              7 Din Visits vs Pichla Hafta
            </span>
            <span className="p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-300">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono-tabular text-white">
              {analytics.thisWeek.visits.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-slate-400 font-mono-tabular">
              Pichla Hafta: {analytics.lastWeek.visits.toLocaleString('en-IN')}
            </span>
          </div>
          <div>
            <DeltaBadge comp={weekVisitsComp} />
          </div>
        </div>

        {/* Card 4: Monthly Visits Comparison */}
        <div className="p-4 sm:p-5 bg-[#131C2E] border border-slate-800/90 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-400">
              30 Din Visits vs Pichla Mahina
            </span>
            <span className="p-1.5 rounded-lg bg-violet-500/10 border border-violet-500/20 text-violet-300">
              <CalendarDays className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono-tabular text-white">
              {analytics.thisMonth.visits.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-slate-400 font-mono-tabular">
              Pichla Mahina: {analytics.lastMonth.visits.toLocaleString('en-IN')}
            </span>
          </div>
          <div>
            <DeltaBadge comp={monthVisitsComp} />
          </div>
        </div>

        {/* Card 5: Accounts & Pro Conversion */}
        <div className="p-4 sm:p-5 bg-[#131C2E] border border-slate-800/90 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-400">
              Accounts & Active Pro
            </span>
            <span className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300">
              <Crown className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono-tabular text-white">
              {users.length.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-amber-300 font-semibold font-mono-tabular">
              {analytics.activeProCount} Pro Active ({analytics.paidConversionPct.toFixed(1)}%)
            </span>
          </div>
          <div>
            <DeltaBadge comp={weekSignupsComp} unit="new (7d)" />
          </div>
        </div>

        {/* Card 6: Exports & Website Shares */}
        <div className="p-4 sm:p-5 bg-[#131C2E] border border-slate-800/90 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-medium text-slate-400">
              Exports & Shares
            </span>
            <span className="p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300">
              <Video className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-3 flex-wrap">
            <span className="text-2xl sm:text-3xl font-extrabold font-mono-tabular text-white">
              {analytics.allTimeTotals.exports.toLocaleString('en-IN')}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-slate-300 font-mono-tabular">
              <Share2 className="w-3.5 h-3.5 text-amber-300" />
              {analytics.allTimeTotals.shares.toLocaleString('en-IN')} Shares
            </span>
          </div>
          <div>
            <DeltaBadge comp={weekExportsComp} unit="exports (7d)" />
          </div>
        </div>
      </div>

      {/* 2. TIME RANGE FILTER BAR FOR GRAPHS */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#131C2E] border border-slate-800/90 rounded-2xl">
        <div className="flex items-center gap-2.5">
          <BarChart3 className="w-4 h-4 text-rose-400 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-white">Live Website Traffic &amp; Earning Graphs</h3>
            <p className="text-[11px] text-slate-400">
              Point par hover ya tap karein exact tarikh ke visits, exports aur earning (₹) dekhne ke liye.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center p-1 bg-[#0B1120] border border-slate-800 rounded-xl gap-1">
          {(
            [
              { id: '7d', label: '7 Days' },
              { id: '30d', label: '30 Days' },
              { id: '90d', label: '90 Days' },
              { id: '12m', label: '12 Months' },
            ] as { id: RangeKey; label: string }[]
          ).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setRange(r.id);
                setHoveredTrafficIdx(null);
                setHoveredRevenueIdx(null);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                range === r.id
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3. TRAFFIC GRAPH (VISITS, EXPORTS, SHARES, SIGNUPS) */}
      <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-base font-bold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan-400" />
              <span>Website Visitors &amp; Activity Graph</span>
            </h4>
            <p className="text-xs text-slate-400 mt-0.5 font-mono-tabular">
              Selected Period: {rangeTotals.visits.toLocaleString('en-IN')} Visits •{' '}
              {rangeTotals.exports.toLocaleString('en-IN')} Exports •{' '}
              {rangeTotals.signups.toLocaleString('en-IN')} New Users
            </p>
          </div>

          {/* Series Toggles */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'visits', label: 'Visits', dot: 'bg-cyan-400', activeBg: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200' },
                { key: 'exports', label: 'Exports', dot: 'bg-rose-400', activeBg: 'border-rose-500/40 bg-rose-500/10 text-rose-200' },
                { key: 'shares', label: 'Shares', dot: 'bg-amber-400', activeBg: 'border-amber-500/40 bg-amber-500/10 text-amber-200' },
                { key: 'signups', label: 'New Users', dot: 'bg-emerald-400', activeBg: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' },
              ] as const
            ).map((item) => {
              const active = seriesVisible[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    setSeriesVisible((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                    active
                      ? item.activeBg
                      : 'border-slate-800 bg-[#0B1220] text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${active ? item.dot : 'bg-slate-600'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Point Inspector Strip */}
        {activeTrafficBucket && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#0B1220] border border-slate-800 rounded-xl text-xs">
            <span className="font-bold text-white">{activeTrafficBucket.fullLabel}</span>
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 font-mono-tabular">
              <span className="text-cyan-300 font-semibold">
                Visits: {activeTrafficBucket.visits.toLocaleString('en-IN')}
              </span>
              <span className="text-rose-300 font-semibold">
                Exports: {activeTrafficBucket.exports.toLocaleString('en-IN')}
              </span>
              <span className="text-amber-300 font-semibold">
                Shares: {activeTrafficBucket.shares.toLocaleString('en-IN')}
              </span>
              <span className="text-emerald-300 font-semibold">
                New Users: {activeTrafficBucket.signups.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        )}

        {/* Responsive SVG Line + Area Chart */}
        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-56 sm:h-64 select-none"
            role="img"
            aria-label="Website Visitors and Activity Chart"
          >
            <defs>
              <linearGradient id="gradVisits" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="gradExports" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FB7185" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#FB7185" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid Lines + Y Labels */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = padT + plotH - t * plotH;
              const val = Math.round(t * trafficMax);
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    x2={svgW - padR}
                    y1={y}
                    y2={y}
                    stroke="#1E293B"
                    strokeDasharray={t === 0 ? undefined : '4 4'}
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="#94A3B8"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Area fills */}
            {seriesVisible.visits && (
              <path d={buildAreaPath((b) => b.visits, trafficMax)} fill="url(#gradVisits)" />
            )}
            {seriesVisible.exports && (
              <path d={buildAreaPath((b) => b.exports, trafficMax)} fill="url(#gradExports)" />
            )}

            {/* Polylines */}
            {seriesVisible.shares && (
              <polyline
                fill="none"
                stroke="#FBBF24"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={buildPolylinePoints((b) => b.shares, trafficMax)}
              />
            )}
            {seriesVisible.signups && (
              <polyline
                fill="none"
                stroke="#34D399"
                strokeWidth="2"
                strokeDasharray="5 3"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={buildPolylinePoints((b) => b.signups, trafficMax)}
              />
            )}
            {seriesVisible.exports && (
              <polyline
                fill="none"
                stroke="#FB7185"
                strokeWidth="2.2"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={buildPolylinePoints((b) => b.exports, trafficMax)}
              />
            )}
            {seriesVisible.visits && (
              <polyline
                fill="none"
                stroke="#22D3EE"
                strokeWidth="2.8"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={buildPolylinePoints((b) => b.visits, trafficMax)}
              />
            )}

            {/* Active Hover Guideline & Dots */}
            {hoveredTrafficIdx !== null && analytics.buckets[hoveredTrafficIdx] && (
              <g>
                <line
                  x1={getX(hoveredTrafficIdx, analytics.buckets.length)}
                  x2={getX(hoveredTrafficIdx, analytics.buckets.length)}
                  y1={padT}
                  y2={padT + plotH}
                  stroke="#475569"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                {seriesVisible.visits && (
                  <circle
                    cx={getX(hoveredTrafficIdx, analytics.buckets.length)}
                    cy={getY(analytics.buckets[hoveredTrafficIdx].visits, trafficMax)}
                    r="5"
                    fill="#22D3EE"
                    stroke="#0B1120"
                    strokeWidth="2"
                  />
                )}
                {seriesVisible.exports && (
                  <circle
                    cx={getX(hoveredTrafficIdx, analytics.buckets.length)}
                    cy={getY(analytics.buckets[hoveredTrafficIdx].exports, trafficMax)}
                    r="4"
                    fill="#FB7185"
                    stroke="#0B1120"
                    strokeWidth="2"
                  />
                )}
              </g>
            )}

            {/* X-Axis Labels + Interactive Hit Zones */}
            {analytics.buckets.map((b, i) => {
              const x = getX(i, analytics.buckets.length);
              const showLabel =
                i === 0 || i === analytics.buckets.length - 1 || i % xTickStep === 0;
              const colW = plotW / Math.max(1, analytics.buckets.length);
              return (
                <g key={b.key}>
                  {showLabel && (
                    <text
                      x={x}
                      y={svgH - 8}
                      textAnchor="middle"
                      fill="#94A3B8"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {b.label}
                    </text>
                  )}
                  <rect
                    x={x - colW / 2}
                    y={padT}
                    width={Math.max(8, colW)}
                    height={plotH}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredTrafficIdx(i)}
                    onClick={() => setHoveredTrafficIdx(i)}
                  />
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* 4. EARNING GRAPH (₹ REVENUE & ORDERS) */}
      <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-base font-bold text-white flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-emerald-400" />
              <span>Website Earning Graph (Approved Revenue ₹)</span>
            </h4>
            <p className="text-xs text-slate-400 mt-0.5 font-mono-tabular">
              Selected Period: {formatInr(rangeTotals.revenue)} ({rangeTotals.orders} Paid Orders)
              {analytics.bestEarningDay.amount > 0 && (
                <>
                  {' '}
                  • Best Day: {formatDayShort(analytics.bestEarningDay.dateKey)} (
                  {formatInr(analytics.bestEarningDay.amount)})
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DeltaBadge comp={weekRevenueComp} isCurrency unit="" />
          </div>
        </div>

        {/* Active Revenue Bucket Inspector */}
        {activeRevenueBucket && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#0B1220] border border-slate-800 rounded-xl text-xs">
            <span className="font-bold text-white">{activeRevenueBucket.fullLabel}</span>
            <div className="flex flex-wrap items-center gap-4 font-mono-tabular">
              <span className="text-emerald-300 font-bold">
                Earning: {formatInr(activeRevenueBucket.revenue)}
              </span>
              <span className="text-slate-300">
                Approved Plans: {activeRevenueBucket.orders}
              </span>
            </div>
          </div>
        )}

        {/* Responsive SVG Revenue Bar Chart */}
        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-52 sm:h-60 select-none"
            role="img"
            aria-label="Website Earning Revenue Chart"
          >
            <defs>
              <linearGradient id="revBarGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#059669" stopOpacity="0.45" />
              </linearGradient>
              <linearGradient id="revBarActiveGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34D399" stopOpacity="1" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0.7" />
              </linearGradient>
            </defs>

            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = padT + plotH - t * plotH;
              const val = Math.round(t * revenueMax);
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    x2={svgW - padR}
                    y1={y}
                    y2={y}
                    stroke="#1E293B"
                    strokeDasharray={t === 0 ? undefined : '4 4'}
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 6}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="#94A3B8"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    ₹{val >= 1000 ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : val}
                  </text>
                </g>
              );
            })}

            {analytics.buckets.map((b, i) => {
              const count = analytics.buckets.length;
              const slotW = plotW / Math.max(1, count);
              const barW = Math.max(4, Math.min(34, slotW * 0.62));
              const centerX = padL + slotW * i + slotW / 2;
              const barH = b.revenue > 0 ? Math.max(4, (b.revenue / revenueMax) * plotH) : 2;
              const barY = padT + plotH - barH;
              const isSelected = hoveredRevenueIdx === i;
              const showLabel = i === 0 || i === count - 1 || i % xTickStep === 0;

              return (
                <g key={b.key}>
                  <rect
                    x={centerX - barW / 2}
                    y={barY}
                    width={barW}
                    height={barH}
                    rx={Math.min(4, barW / 2)}
                    fill={
                      b.revenue <= 0
                        ? '#1E293B'
                        : isSelected
                        ? 'url(#revBarActiveGrad)'
                        : 'url(#revBarGrad)'
                    }
                  />
                  {showLabel && (
                    <text
                      x={centerX}
                      y={svgH - 8}
                      textAnchor="middle"
                      fill="#94A3B8"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {b.label}
                    </text>
                  )}
                  <rect
                    x={centerX - slotW / 2}
                    y={padT}
                    width={Math.max(8, slotW)}
                    height={plotH}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredRevenueIdx(i)}
                    onClick={() => setHoveredRevenueIdx(i)}
                  />
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* 5. TWO-COLUMN INSIGHTS: WEEK/MONTH GROWTH COMPARISON + PLAN-WISE REVENUE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: Week-over-Week & Month-over-Month Side-by-Side Comparison */}
        <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-base font-bold text-white">
                Growth Comparison ({compareMode === 'week' ? 'Pichle Hafte Se' : 'Pichle Mahine Se'})
              </h4>
              <p className="text-xs text-slate-400">
                Pichle {compareMode === 'week' ? 'hafte' : 'mahine'} ke muqable kitna zyada ya kam hua.
              </p>
            </div>
            <div className="inline-flex p-1 bg-[#0B1120] border border-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => setCompareMode('week')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg cursor-pointer ${
                  compareMode === 'week' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                7D vs Pichla Hafta
              </button>
              <button
                type="button"
                onClick={() => setCompareMode('month')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg cursor-pointer ${
                  compareMode === 'month' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                30D vs Pichla Mahina
              </button>
            </div>
          </div>

          <div className="space-y-3.5">
            {activeCompareItems.map((row) => {
              const maxBar = Math.max(1, row.comp.current, row.comp.previous);
              const currPct = Math.round((row.comp.current / maxBar) * 100);
              const prevPct = Math.round((row.comp.previous / maxBar) * 100);
              const fmt = (n: number) =>
                row.isCurrency ? formatInr(n) : n.toLocaleString('en-IN');

              return (
                <div
                  key={row.title}
                  className="p-3 bg-[#0B1220] border border-slate-800/80 rounded-xl space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{row.title}</span>
                    <DeltaBadge comp={row.comp} isCurrency={row.isCurrency} />
                  </div>
                  <div className="space-y-1.5 text-[11px] font-mono-tabular">
                    <div className="flex items-center gap-2">
                      <span className="w-28 shrink-0 text-slate-300">{row.currentLabel}</span>
                      <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${row.barColor} rounded-full transition-all`}
                          style={{ width: `${currPct}%` }}
                        />
                      </div>
                      <span className="w-20 text-right font-bold text-white">
                        {fmt(row.comp.current)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-28 shrink-0 text-slate-500">{row.prevLabel}</span>
                      <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-600 rounded-full transition-all"
                          style={{ width: `${prevPct}%` }}
                        />
                      </div>
                      <span className="w-20 text-right text-slate-400">
                        {fmt(row.comp.previous)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Plan-wise Earning Breakdown + Audience / Website Health */}
        <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
          <div>
            <h4 className="text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>Plan-wise Earning &amp; Website Insights</span>
            </h4>
            <p className="text-xs text-slate-400">
              Kis Pro/VVI plan se kitna sale &amp; earning ho rahi hai + Audience ratio.
            </p>
          </div>

          {/* Plan Breakdown Bars */}
          <div className="space-y-2.5">
            {analytics.planRows.map((pr) => (
              <div key={pr.planId} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">
                    {pr.label}{' '}
                    <span className="text-slate-500 font-mono-tabular">({pr.count} sales)</span>
                  </span>
                  <span className="font-bold font-mono-tabular text-emerald-300">
                    {formatInr(pr.amount)}
                  </span>
                </div>
                <div className="h-2 bg-[#0B1220] border border-slate-800/80 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all"
                    style={{ width: `${Math.max(pr.amount > 0 ? 4 : 0, pr.sharePct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Quick Extra Insight Tiles */}
          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-800/80">
            <div className="p-3 bg-[#0B1220] border border-slate-800 rounded-xl">
              <p className="text-[11px] text-slate-400">Peak Traffic Day</p>
              <p className="text-sm font-bold text-cyan-300 font-mono-tabular mt-0.5">
                {analytics.peakVisitDay.visits > 0
                  ? `${formatDayShort(analytics.peakVisitDay.dateKey)} (${analytics.peakVisitDay.visits})`
                  : 'No visits yet'}
              </p>
            </div>
            <div className="p-3 bg-[#0B1220] border border-slate-800 rounded-xl">
              <p className="text-[11px] text-slate-400">Avg Daily Visits (7D)</p>
              <p className="text-sm font-bold text-white font-mono-tabular mt-0.5">
                {analytics.avgDailyVisits7d.toLocaleString('en-IN')} / day
              </p>
            </div>
            <div className="p-3 bg-[#0B1220] border border-slate-800 rounded-xl">
              <p className="text-[11px] text-slate-400">Free vs Active Pro</p>
              <p className="text-sm font-bold text-amber-300 font-mono-tabular mt-0.5">
                {analytics.freeUsersCount} Free / {analytics.activeProCount} Pro
              </p>
            </div>
            <div className="p-3 bg-[#0B1220] border border-slate-800 rounded-xl">
              <p className="text-[11px] text-slate-400">Payment Approval / Open Tickets</p>
              <p className="text-sm font-bold text-emerald-300 font-mono-tabular mt-0.5">
                {analytics.approvalRatePct.toFixed(0)}% OK • {analytics.openTicketsCount} Tickets
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 6. ENHANCED DAILY ACTIVITY & EARNING LOG TABLE */}
      <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-white">Daily Activity &amp; Earning Log</h3>
            <p className="text-xs text-slate-400">
              Har tarikh ke Visits, New Accounts, Exports, Shares aur Approved Earning (₹).
            </p>
          </div>
          {analytics.tableRows.length > 14 && (
            <button
              type="button"
              onClick={() => setShowAllDaysLog((v) => !v)}
              className="px-3 py-1.5 text-xs font-semibold bg-[#0B1220] hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-xl cursor-pointer transition-colors"
            >
              {showAllDaysLog ? 'Show Last 14 Days' : `Show All (${Math.min(45, analytics.tableRows.length)} Days)`}
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-[#0B1220] text-slate-200 border-b border-slate-800/90">
              <tr>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-4 font-semibold text-right">Daily Visits</th>
                <th className="py-3 px-4 font-semibold text-right">
                  <span className="inline-flex items-center gap-1">
                    <UserPlus className="w-3.5 h-3.5 text-emerald-400" />
                    New Users
                  </span>
                </th>
                <th className="py-3 px-4 font-semibold text-right">Video / PDF Exports</th>
                <th className="py-3 px-4 font-semibold text-right">Shares</th>
                <th className="py-3 px-4 font-semibold text-right text-emerald-300">Earning (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 font-mono-tabular">
              {visibleTableRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-sm text-slate-400">
                    Traffic aur earning data yahan automatic show hoga jaise hi users visit aur purchase karenge.
                  </td>
                </tr>
              ) : (
                visibleTableRows.map((row) => (
                  <tr key={row.dateKey} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 text-white">
                      {row.dateKey === todayKey ? (
                        <span className="inline-flex items-center gap-2">
                          <span>{row.dateKey}</span>
                          <span className="px-1.5 py-0.5 text-[10px] font-bold bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 rounded">
                            Today
                          </span>
                        </span>
                      ) : (
                        row.dateKey
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-300">
                      {row.visits.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-300">
                      {row.signups > 0 ? `+${row.signups}` : '0'}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-300">
                      {row.exports.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-300">
                      {row.shares.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-emerald-300">
                      {row.revenue > 0 ? `${formatInr(row.revenue)} (${row.orders})` : '₹0'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
