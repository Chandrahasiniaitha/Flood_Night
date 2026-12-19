import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { FloodReport, NeighbourhoodPriority } from '../types';

interface FloodChartsProps {
  neighbourhoods: NeighbourhoodPriority[];
  reports: FloodReport[];
}

export function FloodCharts({ neighbourhoods, reports }: FloodChartsProps) {
  const areaChartData = neighbourhoods.map((n) => ({
    name: n.neighbourhood,
    affectedPeople: n.totalAffectedPeople,
    priorityScore: n.priorityScore,
    severity: n.maxSeverity,
    fill:
      n.maxSeverity === 'High'
        ? '#EF4444'
        : n.maxSeverity === 'Medium'
          ? '#F97316'
          : '#EAB308',
  }));

  const reliabilityBuckets = [
    {
      label: 'High (70-100)',
      count: reports.filter((r) => r.reliabilityScore >= 70).length,
      fill: '#10B981',
    },
    {
      label: 'Moderate (45-69)',
      count: reports.filter((r) => r.reliabilityScore >= 45 && r.reliabilityScore < 70).length,
      fill: '#38BDF8',
    },
    {
      label: 'Low (0-44)',
      count: reports.filter((r) => r.reliabilityScore < 45).length,
      fill: '#F59E0B',
    },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Area-wise Flood Severity & Affected People */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Area-wise Flood Severity & Affected People
            </h3>
            <p className="text-xs text-slate-400">
              Color indicates peak severity (Red High · Orange Medium · Yellow Low)
            </p>
          </div>
        </div>

        <div className="h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={areaChartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E3A5F" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={{ stroke: '#1E3A5F' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={{ stroke: '#1E3A5F' }}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#081224',
                  borderColor: '#1E3A5F',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#F1F5F9',
                }}
                formatter={(value: unknown, _name: unknown, item: { payload?: { severity?: string; priorityScore?: number } }) => [
                  `${value} people (Priority ${item?.payload?.priorityScore ?? '-'}/100 · ${item?.payload?.severity ?? ''})`,
                  'Affected',
                ]}
              />
              <Bar dataKey="affectedPeople" radius={[6, 6, 0, 0]} maxBarSize={42}>
                {areaChartData.map((entry) => (
                  <Cell key={entry.name} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Report Reliability Distribution */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Report Reliability Distribution
            </h3>
            <p className="text-xs text-slate-400">
              Rule-based reliability index (0–100), not a scientific probability
            </p>
          </div>
        </div>

        <div className="h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={reliabilityBuckets} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E3A5F" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={{ stroke: '#1E3A5F' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={{ stroke: '#1E3A5F' }}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#081224',
                  borderColor: '#1E3A5F',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#F1F5F9',
                }}
              />
              <Bar dataKey="count" name="Reports" radius={[6, 6, 0, 0]} maxBarSize={56}>
                {reliabilityBuckets.map((entry) => (
                  <Cell key={entry.label} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
