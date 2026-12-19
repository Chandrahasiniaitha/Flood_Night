import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, MapPinOff } from 'lucide-react';
import type {
  FloodReport,
  FloodSeverity,
  IncidentCluster,
  NeighbourhoodPriority,
} from '../types';

interface FloodMapProps {
  neighbourhoods: NeighbourhoodPriority[];
  reports: FloodReport[];
  incidents?: IncidentCluster[];
  compact?: boolean;
  onInspectVerification?: () => void;
}

function getSeverityColor(severity: FloodSeverity): string {
  if (severity === 'High') return '#EF4444'; // Red
  if (severity === 'Medium') return '#F97316'; // Orange
  if (severity === 'Low') return '#EAB308'; // Yellow
  return '#38BDF8';
}

export function FloodMap({
  neighbourhoods,
  reports,
  incidents = [],
  compact = false,
  onInspectVerification,
}: FloodMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const hasInitialFitRef = useRef(false);

  const unmappedReports = reports.filter(
    (r) => r.isMissingLocation || r.isMissingCoordinates
  );

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [17.39, 78.51],
      zoom: 12,
      minZoom: 4,
      maxZoom: 19,
      zoomControl: true,
      scrollWheelZoom: true, // Always zoom around cursor position (never 'center')
      dragging: true,
      doubleClickZoom: true,
      touchZoom: true,
      boxZoom: true,
      keyboard: true,
      inertia: true,
      inertiaDeceleration: 3000,
      inertiaMaxSpeed: 1500,
      wheelDebounceTime: 40,
      wheelPxPerZoomLevel: 60,
      zoomSnap: 0.5,
      zoomDelta: 1,
      zoomAnimation: true,
      fadeAnimation: true,
      markerZoomAnimation: true,
      worldCopyJump: false,
    });

    // Explicitly ensure all core Leaflet interaction handlers are enabled
    map.scrollWheelZoom.enable();
    map.dragging.enable();
    map.doubleClickZoom.enable();
    map.touchZoom.enable();

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors · Synthetic Demo Coordinates',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = group;

    // Keep Leaflet's pixel origin & container size synced so cursor-focused zooming stays accurate
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize({ animate: false, pan: false });
          })
        : null;
    resizeObserver?.observe(container);

    const initSizeTimer = window.setTimeout(() => {
      map.invalidateSize({ animate: false, pan: false });
    }, 0);

    return () => {
      window.clearTimeout(initSizeTimer);
      resizeObserver?.disconnect();
      hasInitialFitRef.current = false;
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const bounds: L.LatLngTuple[] = [];

    for (const area of neighbourhoods) {
      if (!area.hasCoordinates || area.latitude === null || area.longitude === null) {
        continue;
      }
      const color = getSeverityColor(area.maxSeverity);
      const latLng: L.LatLngTuple = [area.latitude, area.longitude];
      bounds.push(latLng);

      const isSyntheticPin = Boolean(area.usesSyntheticCenterPin);
      const areaMappedIncidents = incidents.filter(
        (inc) =>
          inc.isMapped &&
          inc.neighbourhood &&
          inc.neighbourhood.toLowerCase() === area.neighbourhood.toLowerCase()
      );
      const incidentIdList =
        area.mappedIncidentIds && area.mappedIncidentIds.length > 0
          ? area.mappedIncidentIds
          : areaMappedIncidents.map((inc) => inc.incidentId);
      const linkedReportIds =
        area.mappedReportIds && area.mappedReportIds.length > 0
          ? area.mappedReportIds
          : Array.from(new Set(areaMappedIncidents.flatMap((inc) => inc.reportIds)));
      const offMapReportIds = area.unmappedReportIds ?? [];
      const mappedPeopleDisplay = area.mappedEstimatedPeople ?? area.totalAffectedPeople;
      const reportVerificationLabel = area.hasContradiction
        ? 'Contradiction Flagged'
        : area.needsVerification
          ? 'Pending Verification'
          : 'Verified';

      // Single crisp non-interactive outer indicator ring so it never intercepts clicks/drags
      if (isSyntheticPin || area.needsVerification || area.hasContradiction) {
        L.circleMarker(latLng, {
          radius: 21,
          color: area.hasContradiction ? '#F59E0B' : '#38BDF8',
          weight: 2,
          dashArray: '4 4',
          fillColor: area.hasContradiction ? '#F59E0B' : '#38BDF8',
          fillOpacity: 0.13,
          interactive: false,
        }).addTo(group);
      }

      // Strictly one primary map marker per mapped neighbourhood (never duplicate-stacked for linked duplicates)
      const marker = L.circleMarker(latLng, {
        radius: Math.min(18, Math.max(10, 9 + Math.round(mappedPeopleDisplay / 10))),
        color: isSyntheticPin ? '#38BDF8' : '#07101F',
        weight: isSyntheticPin ? 2.5 : 2,
        fillColor: color,
        fillOpacity: 0.9,
      }).addTo(group);

      const popupHtml = `
        <div style="min-width: 245px; font-family: 'DM Sans', sans-serif;">
          <div style="font-weight: 700; font-size: 14px; color: #F8FAFC; margin-bottom: 2px;">
            ${area.neighbourhood}
          </div>
          <div style="font-size: 11px; color: #7DD3FC; margin-bottom: 6px; font-family: monospace;">
            ${incidentIdList.length > 0 ? incidentIdList.join(', ') : 'Mapped'} · ${reportVerificationLabel}
          </div>
          <div style="font-size: 12px; color: #94A3B8; margin-bottom: 8px;">
            ${area.priorityLevel} Priority · Score ${area.priorityScore}/100
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; font-size: 12px; margin-bottom: 8px;">
            <div><span style="color:#94A3B8;">Severity:</span> <strong style="color:${color};">${area.maxSeverity}</strong></div>
            <div><span style="color:#94A3B8;">Mapped Est.:</span> <strong style="color:#F8FAFC;">${mappedPeopleDisplay}</strong> <span style="color:#94A3B8; font-size:10px;">(${area.confirmedAffectedPeople} conf.)</span></div>
            <div><span style="color:#94A3B8;">Reports:</span> <strong style="color:#F8FAFC;">${linkedReportIds.length} mapped</strong></div>
            <div><span style="color:#94A3B8;">Reliability:</span> <strong style="color:#F8FAFC;">${area.averageReliability}/100</strong></div>
          </div>
          ${
            linkedReportIds.length > 0
              ? `<div style="font-size: 10px; color: #CBD5E1; margin-bottom: 4px; font-family: monospace;">Mapped IDs: ${linkedReportIds.join(', ')}</div>`
              : ''
          }
          ${
            offMapReportIds.length > 0
              ? `<div style="font-size: 10px; color: #FCD34D; margin-bottom: 6px; font-family: monospace;">Off-map (no GPS): ${offMapReportIds.join(', ')} (+${area.unmappedEstimatedPeople ?? 0} est.)</div>`
              : ''
          }
          ${
            area.hasContradiction
              ? '<div style="font-size: 11px; color: #FBBF24; margin-bottom: 4px;">Contradiction flagged — verification required</div>'
              : area.needsVerification
                ? '<div style="font-size: 11px; color: #7DD3FC; margin-bottom: 4px;">Includes pending verification reports</div>'
                : '<div style="font-size: 11px; color: #34D399; margin-bottom: 4px;">Location and reports verified</div>'
          }
          <div style="font-size: 10px; color: ${isSyntheticPin ? '#7DD3FC' : '#64748B'}; border-top: 1px solid #1E3A5F; padding-top: 5px; margin-top: 5px;">
            ${
              isSyntheticPin
                ? 'Synthetic neighbourhood-center pin (approximate)'
                : 'Synthetic demo coordinates'
            }: ${area.latitude.toFixed(4)}, ${area.longitude.toFixed(4)}
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml);
    }

    // Only frame the map once on initial load so subsequent data refreshes never reset user zoom/pan
    if (!hasInitialFitRef.current && bounds.length > 0) {
      hasInitialFitRef.current = true;
      map.invalidateSize({ animate: false, pan: false });
      if (bounds.length > 1) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13, animate: false });
      } else {
        map.setView(bounds[0], 13, { animate: false });
      }
    }
  }, [neighbourhoods, incidents]);

  return (
    <div className={`grid grid-cols-1 ${compact ? 'xl:grid-cols-3' : 'lg:grid-cols-3'} gap-4`}>
      <div
        className={`${
          compact ? 'xl:col-span-2' : 'lg:col-span-2'
        } bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl overflow-hidden flex flex-col`}
      >
        <div className="px-4 py-3 border-b border-[#1E3A5F] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Interactive Neighbourhood Flood Map (Synthetic Coordinates)
            </h3>
            <p className="text-xs text-slate-400">
              Showing {neighbourhoods.filter((n) => n.hasCoordinates).length} mapped areas · {unmappedReports.length} unmapped report(s) held off map until verified
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444]" />
              High
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F97316]" />
              Medium
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#EAB308]" />
              Low
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full border-2 border-dashed border-sky-400" />
              Synthetic Center Pin
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full border-2 border-dashed border-amber-400" />
              Needs Verification
            </span>
          </div>
        </div>

        <div
          ref={mapContainerRef}
          className={`relative isolate w-full ${compact ? 'h-[340px]' : 'h-[480px]'} z-0`}
        />
      </div>

      {/* Separate list for reports without usable coordinates */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl flex flex-col">
        <div className="px-4 py-3 border-b border-[#1E3A5F] flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <MapPinOff className="w-4 h-4 text-amber-400 shrink-0" />
              Unmapped Reports ({unmappedReports.length})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Held off map — coordinates never guessed
            </p>
          </div>
          {onInspectVerification && unmappedReports.length > 0 && (
            <button
              type="button"
              onClick={onInspectVerification}
              className="px-2.5 py-1.5 text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-500/30 rounded-lg hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0"
            >
              Verify Queue
            </button>
          )}
        </div>

        <div className="p-3 space-y-2.5 overflow-y-auto max-h-[420px]">
          {unmappedReports.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">
              All incoming reports currently have usable coordinates.
            </div>
          ) : (
            unmappedReports.map((r) => (
              <div
                key={r.id}
                className="p-3 rounded-lg bg-[#081224] border border-[#1E3A5F] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-slate-200 tabular-nums">
                    {r.id} · {r.channel}
                  </span>
                  <span className="text-amber-300 font-medium inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {r.isMissingLocation ? 'No Area' : 'No GPS Pin'}
                  </span>
                </div>
                <p className="text-xs text-slate-300 line-clamp-2">{r.message}</p>
                <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>
                    Area: {r.neighbourhood ?? 'Unknown'} · People: {r.affectedPeople ?? 'Unknown'}
                  </span>
                  <span>Rel: {r.reliabilityScore}/100</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
