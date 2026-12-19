import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { ArcLayer, LineLayer, PolygonLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import { H3HexagonLayer } from '@deck.gl/geo-layers';
import { cellToBoundary } from 'h3-js';
import type { ConfidenceEdge, GroundAssessment, RankedCandidate } from '../types/hexair';
import { CPCB_BAND_STYLE } from '../data/fallbackData';

export interface HexMapCanvasProps {
  grounds: GroundAssessment[];
  selectedGroundId: string;
  onSelectGround: (groundId: string) => void;
  showRes8?: boolean;
  showRes7?: boolean;
  showCamsRect?: boolean;
  showRes4?: boolean;
  showEdges?: boolean;
  edges?: ConfidenceEdge[];
  nextGround?: RankedCandidate | null;
  pitch?: number;
  zoom?: number;
  className?: string;
}

const DELHI_MONOCHROME_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  name: 'HexAir Monochrome Delhi NCR',
  sources: {
    'delhi-arterials': {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { kind: 'river' },
            geometry: {
              type: 'Polygon',
              coordinates: [[
                [77.265, 28.74],
                [77.285, 28.68],
                [77.295, 28.62],
                [77.31, 28.55],
                [77.332, 28.55],
                [77.316, 28.62],
                [77.305, 28.68],
                [77.288, 28.74],
                [77.265, 28.74],
              ]],
            },
          },
          {
            type: 'Feature',
            properties: { kind: 'park' },
            geometry: {
              type: 'Polygon',
              coordinates: [[
                [77.213, 28.589],
                [77.226, 28.589],
                [77.226, 28.597],
                [77.213, 28.597],
                [77.213, 28.589],
              ]],
            },
          },
          {
            type: 'Feature',
            properties: { kind: 'park' },
            geometry: {
              type: 'Polygon',
              coordinates: [[
                [77.187, 28.591],
                [77.2, 28.591],
                [77.2, 28.6],
                [77.187, 28.6],
                [77.187, 28.591],
              ]],
            },
          },
          {
            type: 'Feature',
            properties: { kind: 'ring' },
            geometry: {
              type: 'LineString',
              coordinates: [
                [77.14, 28.63],
                [77.2, 28.68],
                [77.27, 28.65],
                [77.27, 28.56],
                [77.2, 28.54],
                [77.14, 28.57],
                [77.14, 28.63],
              ],
            },
          },
          {
            type: 'Feature',
            properties: { kind: 'outer' },
            geometry: {
              type: 'LineString',
              coordinates: [
                [77.03, 28.66],
                [77.18, 28.74],
                [77.34, 28.69],
                [77.35, 28.52],
                [77.18, 28.42],
                [77.01, 28.48],
                [77.03, 28.66],
              ],
            },
          },
          {
            type: 'Feature',
            properties: { kind: 'axis' },
            geometry: {
              type: 'MultiLineString',
              coordinates: [
                [[76.98, 28.613], [77.39, 28.613]],
                [[77.219, 28.4], [77.219, 28.76]],
                [[77.06, 28.48], [77.34, 28.7]],
                [[77.06, 28.7], [77.32, 28.5]],
              ],
            },
          },
        ],
      },
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#0D131A' },
    },
    {
      id: 'yamuna-channel',
      type: 'fill',
      source: 'delhi-arterials',
      filter: ['==', ['get', 'kind'], 'river'],
      paint: { 'fill-color': '#131D28' },
    },
    {
      id: 'delhi-parks',
      type: 'fill',
      source: 'delhi-arterials',
      filter: ['==', ['get', 'kind'], 'park'],
      paint: { 'fill-color': '#162421' },
    },
    {
      id: 'delhi-roads',
      type: 'line',
      source: 'delhi-arterials',
      filter: ['match', ['get', 'kind'], ['ring', 'outer', 'axis'], true, false],
      paint: {
        'line-color': '#253241',
        'line-width': 1.35,
      },
    },
  ],
};

function shortLabel(name: string): string {
  return name.split('(')[0].trim().split(' ').slice(0, 2).join(' ');
}

export default function HexMapCanvas({
  grounds,
  selectedGroundId,
  onSelectGround,
  showRes8 = true,
  showRes7 = false,
  showCamsRect = true,
  showRes4 = false,
  showEdges = true,
  edges = [],
  nextGround = null,
  pitch = 44,
  zoom = 10.8,
  className = '',
}: HexMapCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    ground: GroundAssessment;
  } | null>(null);

  const selectedGround = useMemo(
    () => grounds.find((g) => g.ground_id === selectedGroundId) || grounds[0],
    [grounds, selectedGroundId],
  );

  const layers = useMemo(() => {
    const result: unknown[] = [];

    // 1. Optional H3 Res 4 scale illustration outline (never CAMS grid boundary)
    if (showRes4 && selectedGround?.h3_res4_parent) {
      try {
        const poly = cellToBoundary(selectedGround.h3_res4_parent, true);
        result.push(
          new PolygonLayer({
            id: 'hex-res4-scale-ref',
            data: [{ polygon: poly }],
            getPolygon: (d: { polygon: [number, number][] }) => d.polygon,
            filled: true,
            getFillColor: [122, 130, 139, 18],
            stroked: true,
            getLineColor: [148, 163, 184, 180],
            getLineWidth: 2,
            lineWidthMinPixels: 1.5,
            pickable: false,
          }),
        );
      } catch {
        // ignore invalid cell
      }
    }

    // 2. Rectangular CAMS ~0.4 deg grid footprint (returned_lat +/- 0.2, returned_lon +/- 0.2)
    if (showCamsRect && selectedGround?.cams_grid_bounds) {
      const [minLat, minLon, maxLat, maxLon] = selectedGround.cams_grid_bounds;
      const rectPoly: [number, number][] = [
        [minLon, minLat],
        [maxLon, minLat],
        [maxLon, maxLat],
        [minLon, maxLat],
        [minLon, minLat],
      ];
      result.push(
        new PolygonLayer({
          id: 'cams-rect-bounds',
          data: [{ polygon: rectPoly }],
          getPolygon: (d: { polygon: [number, number][] }) => d.polygon,
          filled: true,
          getFillColor: [56, 189, 248, 16],
          stroked: true,
          getLineColor: [123, 144, 155, 220],
          getLineWidth: 2,
          lineWidthMinPixels: 1.5,
          pickable: false,
        }),
      );
    }

    // 3. Optional H3 Res 7 coarse neighborhood polygons
    if (showRes7 && grounds.length > 0) {
      const seenRes7 = new Set<string>();
      const res7Items = grounds
        .filter((g) => {
          if (!g.h3_res7 || seenRes7.has(g.h3_res7)) return false;
          seenRes7.add(g.h3_res7);
          return true;
        })
        .map((g) => ({
          id: g.h3_res7,
          polygon: cellToBoundary(g.h3_res7, true),
        }));

      result.push(
        new PolygonLayer({
          id: 'hex-res7-outlines',
          data: res7Items,
          getPolygon: (d: { polygon: [number, number][] }) => d.polygon,
          filled: true,
          getFillColor: [91, 99, 108, 22],
          stroked: true,
          getLineColor: [148, 163, 184, 150],
          getLineWidth: 1.5,
          lineWidthMinPixels: 1,
          pickable: false,
        }),
      );
    }

    // 4. H3 Res 8 3D Extruded Hexagons (Solid live monitor vs muted CAMS fallback)
    if (showRes8 && grounds.length > 0) {
      result.push(
        new H3HexagonLayer<GroundAssessment>({
          id: 'hex-res8-grounds',
          data: grounds,
          pickable: true,
          autoHighlight: true,
          highlightColor: [56, 189, 248, 95],
          wireframe: false,
          filled: true,
          extruded: true,
          elevationScale: 7,
          getHexagon: (d) => d.h3_res8,
          getElevation: (d) => {
            const base = Math.max(45, Math.min(280, d.pm25 ?? 65));
            return d.ground_id === selectedGroundId ? base * 1.4 : base;
          },
          getFillColor: (d) => {
            const rgb = (CPCB_BAND_STYLE[d.exposure_band || 'INSUFFICIENT_DATA'] || CPCB_BAND_STYLE.INSUFFICIENT_DATA).rgb;
            const alpha = d.data_source_type === 'MODEL_ESTIMATE' ? 125 : 225;
            return [rgb[0], rgb[1], rgb[2], alpha];
          },
          getLineColor: (d) => {
            if (d.ground_id === selectedGroundId) return [56, 189, 248, 255];
            return d.data_source_type === 'MODEL_ESTIMATE' ? [148, 163, 184, 185] : [246, 246, 243, 220];
          },
          lineWidthMinPixels: 2,
          onHover: (info) => {
            if (info.object) {
              setHoverInfo({ x: info.x, y: info.y, ground: info.object });
            } else {
              setHoverInfo(null);
            }
          },
          onClick: (info) => {
            if (info.object) {
              onSelectGround(info.object.ground_id);
            }
          },
          updateTriggers: {
            getElevation: [selectedGroundId, grounds],
            getFillColor: [grounds],
            getLineColor: [selectedGroundId, grounds],
          },
        }),
      );

      // Ground names anchored above hexes
      result.push(
        new TextLayer<GroundAssessment>({
          id: 'ground-labels',
          data: grounds,
          getPosition: (d) => [d.lon, d.lat, 1900],
          getText: (d) => shortLabel(d.name),
          getSize: 12,
          getColor: (d) => (d.ground_id === selectedGroundId ? [56, 189, 248, 255] : [241, 245, 249, 230]),
          getBackgroundColor: [11, 16, 23, 210],
          background: true,
          backgroundPadding: [4, 2],
          fontFamily: 'IBM Plex Mono, monospace',
          fontWeight: 600,
          getPixelOffset: [0, -14],
          pickable: true,
          onClick: (info) => {
            if (info.object) {
              onSelectGround(info.object.ground_id);
            }
          },
        }),
      );
    }

    // 5. Station -> Ground Confidence Edges + Ground -> Next Ground Straight-Line Arc
    if (showEdges && selectedGround) {
      const liveEdges = edges.filter((e) => e.data_source_type === 'LIVE');
      if (liveEdges.length > 0) {
        result.push(
          new LineLayer<ConfidenceEdge>({
            id: 'station-ground-edges',
            data: liveEdges,
            getSourcePosition: (d) => [d.returned_lon, d.returned_lat, 20],
            getTargetPosition: () => [selectedGround.lon, selectedGround.lat, 20],
            getColor: [250, 204, 21, 225],
            getWidth: (d) => Math.max(2, (d.contribution_pct / 100) * 5),
            widthMinPixels: 2,
          }),
        );
        result.push(
          new ScatterplotLayer<ConfidenceEdge>({
            id: 'station-nodes',
            data: liveEdges,
            getPosition: (d) => [d.returned_lon, d.returned_lat, 30],
            getFillColor: [250, 204, 21, 255],
            getLineColor: [15, 20, 25, 255],
            stroked: true,
            lineWidthMinPixels: 2,
            radiusMinPixels: 6,
            getRadius: 240,
          }),
        );
        result.push(
          new TextLayer<ConfidenceEdge>({
            id: 'station-labels',
            data: liveEdges,
            getPosition: (d) => [d.returned_lon, d.returned_lat, 120],
            getText: (d) => `${d.station_id} · ${d.d_km} km`,
            getSize: 11,
            getColor: [254, 240, 138, 255],
            getBackgroundColor: [15, 20, 25, 225],
            background: true,
            backgroundPadding: [4, 2],
            fontFamily: 'IBM Plex Mono, monospace',
            getPixelOffset: [0, 16],
          }),
        );
      }

      if (nextGround && nextGround.ground_id !== selectedGround.ground_id) {
        result.push(
          new ArcLayer<RankedCandidate>({
            id: 'reroute-arc',
            data: [nextGround],
            getSourcePosition: () => [selectedGround.lon, selectedGround.lat],
            getTargetPosition: (d) => [d.lon, d.lat],
            getSourceColor: [56, 189, 248, 255],
            getTargetColor: [34, 197, 94, 255],
            getWidth: 3.5,
            widthMinPixels: 3,
            greatCircle: false,
          }),
        );
      }
    }

    return result;
  }, [
    grounds,
    selectedGround,
    selectedGroundId,
    showRes8,
    showRes7,
    showCamsRect,
    showRes4,
    showEdges,
    edges,
    nextGround,
    onSelectGround,
  ]);

  useEffect(() => {
    if (!containerRef.current) return;

    let map: maplibregl.Map | null = null;
    let overlay: MapboxOverlay | null = null;
    let observer: ResizeObserver | null = null;

    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: DELHI_MONOCHROME_STYLE,
        center: [77.205, 28.59],
        zoom,
        pitch,
        bearing: -10,
        attributionControl: false,
      });

      overlay = new MapboxOverlay({
        interleaved: false,
        layers: [],
      });
      map.addControl(overlay);
      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');

      map.on('load', () => {
        setMapReady(true);
        map?.resize();
      });

      if (wrapperRef.current && typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => {
          map?.resize();
        });
        observer.observe(wrapperRef.current);
      }

      mapRef.current = map;
      overlayRef.current = overlay;
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL initialization failed');
    }

    return () => {
      observer?.disconnect();
      if (overlay) {
        try {
          overlay.finalize();
        } catch {
          // ignore cleanup error
        }
      }
      map?.remove();
      mapRef.current = null;
      overlayRef.current = null;
      setMapReady(false);
    };
  }, [pitch, zoom]);

  useEffect(() => {
    if (overlayRef.current) {
      overlayRef.current.setProps({ layers: layers as never[] });
    }
  }, [layers, mapReady]);

  // Smooth pan when selected ground changes
  useEffect(() => {
    if (mapRef.current && mapReady && selectedGround) {
      mapRef.current.easeTo({
        center: [selectedGround.lon, selectedGround.lat],
        duration: 550,
        essential: true,
      });
    }
  }, [selectedGroundId, mapReady]);

  // SVG Fallback if WebGL context is unavailable on host GPU
  if (webglError) {
    const project = (lat: number, lon: number): [number, number] => {
      const x = ((lon - 77.0) / 0.38) * 900 + 80;
      const y = (1 - (lat - 28.42) / 0.32) * 520 + 60;
      return [x, y];
    };

    return (
      <div ref={wrapperRef} className={`relative w-full h-full min-h-[520px] bg-map-canvas ${className}`}>
        <svg viewBox="0 0 1060 640" className="w-full h-full block">
          <rect width="1060" height="640" fill="#0D131A" />
          {grounds.map((g) => {
            const [cx, cy] = project(g.lat, g.lon);
            const meta = CPCB_BAND_STYLE[g.exposure_band || 'INSUFFICIENT_DATA'] || CPCB_BAND_STYLE.INSUFFICIENT_DATA;
            const isSel = g.ground_id === selectedGroundId;
            return (
              <g key={g.ground_id} className="cursor-pointer" onClick={() => onSelectGround(g.ground_id)}>
                <polygon
                  points={`${cx},${cy - 22} ${cx + 19},${cy - 11} ${cx + 19},${cy + 11} ${cx},${cy + 22} ${cx - 19},${cy + 11} ${cx - 19},${cy - 11}`}
                  fill={meta.hex}
                  fillOpacity={g.data_source_type === 'MODEL_ESTIMATE' ? 0.45 : 0.78}
                  stroke={isSel ? '#38BDF8' : '#F6F6F3'}
                  strokeWidth={isSel ? 3 : 1.5}
                  strokeDasharray={g.data_source_type === 'MODEL_ESTIMATE' ? '4 3' : undefined}
                />
                <text x={cx} y={cy + 36} textAnchor="middle" fill="#F1F5F9" fontSize="11" fontFamily="IBM Plex Mono">
                  {shortLabel(g.name)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  return (
    <div ref={wrapperRef} className={`relative w-full h-full min-h-[520px] bg-map-canvas ${className}`}>
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {/* Interactive Hex Hover Tooltip */}
      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-20 bg-map-surface/95 border border-outline/40 px-md py-sm text-on-primary shadow-lg"
          style={{
            left: Math.min(hoverInfo.x + 14, 520),
            top: Math.max(hoverInfo.y - 12, 16),
          }}
        >
          <div className="font-title text-title-sm">{hoverInfo.ground.name}</div>
          <div className="font-mono text-mono-sm text-slate-300 tabular-nums">
            Res8: {hoverInfo.ground.h3_res8}
          </div>
          <div className="mt-xs flex items-center gap-sm font-mono text-mono-sm tabular-nums">
            <span
              className="px-xs py-0.5 text-white"
              style={{
                backgroundColor: (
                  CPCB_BAND_STYLE[hoverInfo.ground.exposure_band || 'INSUFFICIENT_DATA'] ||
                  CPCB_BAND_STYLE.INSUFFICIENT_DATA
                ).hex,
              }}
            >
              {hoverInfo.ground.exposure_band}
            </span>
            <span>{hoverInfo.ground.confidence_tier} CONF</span>
            <span>PM2.5: {hoverInfo.ground.pm25 != null ? `${Math.round(hoverInfo.ground.pm25)} µg/m³` : 'N/A'}</span>
          </div>
          <div className="mt-xs font-mono text-mono-sm text-slate-400">
            {hoverInfo.ground.data_source_type} · {hoverInfo.ground.metric_basis}
          </div>
        </div>
      )}
    </div>
  );
}
