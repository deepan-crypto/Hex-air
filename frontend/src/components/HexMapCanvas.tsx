import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { ArcLayer, LineLayer, PolygonLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import { H3HexagonLayer } from '@deck.gl/geo-layers';
import { gridDisk } from 'h3-js';
import type { ConfidenceEdge, GroundAssessment, Persona, RankedCandidate } from '../types/hexair';
import { CPCB_BAND_STYLE } from '../data/fallbackData';
import { getRoadCorridor, shortCorridorLabel } from '../data/roadCorridors';
import { evaluateRoadReadiness } from '../utils/roadReadiness';

export type BasemapMode = 'cyber_dark' | 'city_street';

export interface HexMapCanvasProps {
  grounds: GroundAssessment[];
  selectedGroundId: string;
  onSelectGround: (groundId: string) => void;
  persona?: Persona;
  animateIntro?: boolean;
  basemapMode?: BasemapMode;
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

const STYLE_URLS: Record<BasemapMode, string> = {
  cyber_dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  city_street: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
};

const OFFLINE_FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  name: 'hex-air-lane Offline Vector Fallback',
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0D131A' } }],
};

export default function HexMapCanvas({
  grounds,
  selectedGroundId,
  onSelectGround,
  persona = 'elder',
  animateIntro = false,
  basemapMode = 'cyber_dark',
  showRes8 = true,
  showRes7 = true,
  showCamsRect = true,
  showRes4 = false,
  showEdges = true,
  edges = [],
  nextGround = null,
  pitch = 42,
  zoom = 11.2,
  className = '',
}: HexMapCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [mountedExtrude, setMountedExtrude] = useState(!animateIntro);
  const [pulsePhase, setPulsePhase] = useState(0);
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

  // Subtle radar pulse animation for target hub
  useEffect(() => {
    const id = window.setInterval(() => {
      setPulsePhase((p) => (p + 1) % 24);
    }, 90);
    return () => window.clearInterval(id);
  }, []);

  // Build contiguous H3 Res 7 city mosaic using gridDisk around grounds
  const res7MosaicData = useMemo(() => {
    if (!showRes7 || grounds.length === 0) return [];
    const cellMap = new Map<
      string,
      { hex: string; rgb: [number, number, number]; isCore: boolean; isModel: boolean }
    >();

    for (const g of grounds) {
      if (!g.h3_res7) continue;
      const rgb = (
        CPCB_BAND_STYLE[g.exposure_band || 'INSUFFICIENT_DATA'] ||
        CPCB_BAND_STYLE.INSUFFICIENT_DATA
      ).rgb;
      const isModel = g.data_source_type === 'MODEL_ESTIMATE';

      let disk: string[] = [g.h3_res7];
      try {
        disk = gridDisk(g.h3_res7, 1);
      } catch {
        disk = [g.h3_res7];
      }

      for (const cell of disk) {
        const isCore = cell === g.h3_res7;
        const existing = cellMap.get(cell);
        if (!existing || isCore) {
          cellMap.set(cell, { hex: cell, rgb, isCore, isModel });
        }
      }
    }
    return Array.from(cellMap.values());
  }, [grounds, showRes7]);

  const layers = useMemo(() => {
    const result: unknown[] = [];

    // 1. Optional H3 Res 4 scale illustration outline (highPrecision: 'auto' on H3HexagonLayer)
    if (showRes4 && selectedGround?.h3_res4_parent) {
      result.push(
        new H3HexagonLayer<{ hex: string }>({
          id: 'hex-res4-scale-ref',
          data: [{ hex: selectedGround.h3_res4_parent }],
          highPrecision: 'auto',
          extruded: false,
          filled: true,
          stroked: true,
          getHexagon: (d) => d.hex,
          getFillColor: [148, 163, 184, 16],
          getLineColor: [148, 163, 184, 195],
          getLineWidth: 2,
          lineWidthMinPixels: 1.5,
          pickable: false,
        }),
      );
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
          getFillColor: [56, 189, 248, 12],
          stroked: true,
          getLineColor: [100, 116, 139, 210],
          getLineWidth: 2,
          lineWidthMinPixels: 1.5,
          pickable: false,
        }),
      );
    }

    // 3. Translucent Contiguous H3 Res 7 City Mosaic
    if (showRes7 && res7MosaicData.length > 0) {
      result.push(
        new H3HexagonLayer<{
          hex: string;
          rgb: [number, number, number];
          isCore: boolean;
          isModel: boolean;
        }>({
          id: 'hex-res7-mosaic',
          data: res7MosaicData,
          highPrecision: true,
          extruded: false,
          filled: true,
          stroked: true,
          getHexagon: (d) => d.hex,
          getFillColor: (d) => {
            const alpha = d.isCore ? (d.isModel ? 65 : 95) : d.isModel ? 36 : 55;
            return [d.rgb[0], d.rgb[1], d.rgb[2], alpha];
          },
          getLineColor: (d) => [d.rgb[0], d.rgb[1], d.rgb[2], d.isCore ? 175 : 95],
          lineWidthMinPixels: 1,
          pickable: false,
          transitions: {
            getFillColor: { duration: 500 },
          },
          updateTriggers: {
            getFillColor: [persona, grounds],
          },
        }),
      );
    }

    // 4. Concentric Radar Pulse Rings around selected ground
    if (selectedGround) {
      const t = pulsePhase / 24;
      const pulseRadius = 450 + t * 1450;
      const pulseAlpha = Math.round((1 - t) * 185);
      result.push(
        new ScatterplotLayer({
          id: 'selected-radar-static-outer',
          data: [selectedGround],
          getPosition: (d: GroundAssessment) => [d.lon, d.lat, 8],
          getRadius: 1500,
          filled: true,
          getFillColor: [56, 189, 248, 22],
          stroked: true,
          getLineColor: [56, 189, 248, 130],
          lineWidthMinPixels: 1.5,
        }),
        new ScatterplotLayer({
          id: 'selected-radar-pulse',
          data: [selectedGround],
          getPosition: (d: GroundAssessment) => [d.lon, d.lat, 10],
          getRadius: pulseRadius,
          filled: false,
          stroked: true,
          getLineColor: [56, 189, 248, pulseAlpha],
          lineWidthMinPixels: 2,
          updateTriggers: {
            getRadius: [pulsePhase],
            getLineColor: [pulsePhase],
          },
        }),
      );
    }

    // 5. H3 Res 8 3D Extruded Target Ground Hexagons with GPU Transitions (0 -> height on mount + persona morph)
    if (showRes8 && grounds.length > 0) {
      const personaScale = persona === 'cricket' ? 1.18 : 1.0;
      result.push(
        new H3HexagonLayer<GroundAssessment>({
          id: 'hex-res8-grounds',
          data: grounds,
          highPrecision: true,
          pickable: true,
          autoHighlight: true,
          highlightColor: [56, 189, 248, 110],
          wireframe: false,
          stroked: true,
          filled: true,
          extruded: true,
          elevationScale: 5.5,
          getHexagon: (d) => d.h3_res8,
          getElevation: (d) => {
            if (!mountedExtrude) return 0;
            const base = Math.max(40, Math.min(260, d.pm25 ?? 65)) * personaScale;
            return d.ground_id === selectedGroundId ? base * 1.35 : base;
          },
          getFillColor: (d) => {
            const rgb = (
              CPCB_BAND_STYLE[d.exposure_band || 'INSUFFICIENT_DATA'] ||
              CPCB_BAND_STYLE.INSUFFICIENT_DATA
            ).rgb;
            const alpha = d.data_source_type === 'MODEL_ESTIMATE' ? 140 : 215;
            return [rgb[0], rgb[1], rgb[2], alpha];
          },
          getLineColor: (d) => {
            if (d.ground_id === selectedGroundId) return [56, 189, 248, 255];
            return d.data_source_type === 'MODEL_ESTIMATE'
              ? [148, 163, 184, 210]
              : [255, 255, 255, 225];
          },
          lineWidthMinPixels: 2,
          transitions: {
            getElevation: { duration: 900 },
            getFillColor: { duration: 500 },
          },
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
            getElevation: [selectedGroundId, grounds, persona, mountedExtrude],
            getFillColor: [grounds, persona, mountedExtrude],
            getLineColor: [selectedGroundId, grounds, persona],
          },
        }),
      );

      result.push(
        new TextLayer<GroundAssessment>({
          id: 'ground-labels',
          data: grounds,
          getPosition: (d) => [d.lon, d.lat, 1550],
          getText: (d) => shortCorridorLabel(getRoadCorridor(d.ground_id, d.name).roadName),
          getSize: 11,
          getColor: (d) =>
            d.ground_id === selectedGroundId ? [56, 189, 248, 255] : [241, 245, 249, 245],
          getBackgroundColor: [11, 16, 23, 225],
          background: true,
          backgroundPadding: [5, 3],
          fontFamily: 'IBM Plex Mono, monospace',
          fontWeight: 600,
          getPixelOffset: [0, -14],
          pickable: true,
          updateTriggers: {
            getColor: [selectedGroundId],
          },
          onClick: (info) => {
            if (info.object) {
              onSelectGround(info.object.ground_id);
            }
          },
        }),
      );
    }

    // 6. Station -> Ground Confidence Edges + Ground -> Next Ground Straight-Line Arc
    if (showEdges && selectedGround) {
      const liveEdges = edges.filter((e) => e.data_source_type === 'LIVE');
      if (liveEdges.length > 0) {
        result.push(
          new LineLayer<ConfidenceEdge>({
            id: 'station-ground-edges',
            data: liveEdges,
            getSourcePosition: (d) => [d.returned_lon, d.returned_lat, 25],
            getTargetPosition: () => [selectedGround.lon, selectedGround.lat, 25],
            getColor: [250, 204, 21, 235],
            getWidth: (d) => Math.max(2, (d.contribution_pct / 100) * 5),
            widthMinPixels: 2.5,
          }),
          new ScatterplotLayer<ConfidenceEdge>({
            id: 'station-nodes',
            data: liveEdges,
            getPosition: (d) => [d.returned_lon, d.returned_lat, 35],
            getFillColor: [250, 204, 21, 255],
            getLineColor: [15, 20, 25, 255],
            stroked: true,
            lineWidthMinPixels: 2,
            radiusMinPixels: 6,
            getRadius: 240,
          }),
          new TextLayer<ConfidenceEdge>({
            id: 'station-labels',
            data: liveEdges,
            getPosition: (d) => [d.returned_lon, d.returned_lat, 120],
            getText: (d) => `${d.station_id} · ${d.d_km} km`,
            getSize: 11,
            getColor: [254, 240, 138, 255],
            getBackgroundColor: [15, 20, 25, 230],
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
            getWidth: 4,
            widthMinPixels: 3,
            greatCircle: false,
          }),
        );
      }
    }

    return result;
  }, [
    grounds,
    res7MosaicData,
    selectedGround,
    selectedGroundId,
    persona,
    mountedExtrude,
    pulsePhase,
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
    let extrudeTimer: number | null = null;

    try {
      const initialPitch = animateIntro ? 0 : pitch;
      map = new maplibregl.Map({
        container: containerRef.current,
        style: STYLE_URLS[basemapMode],
        center: [77.212, 28.598],
        zoom,
        pitch: initialPitch,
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
        if (animateIntro) {
          map?.easeTo({ pitch, duration: 1100, essential: true });
          extrudeTimer = window.setTimeout(() => setMountedExtrude(true), 120);
        }
      });

      map.on('error', () => {
        if (!mapReady && map) {
          map.setStyle(OFFLINE_FALLBACK_STYLE);
        }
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
      if (extrudeTimer !== null) window.clearTimeout(extrudeTimer);
      observer?.disconnect();
      if (overlay) {
        try {
          overlay.finalize();
        } catch {
          // ignore cleanup
        }
      }
      map?.remove();
      mapRef.current = null;
      overlayRef.current = null;
      setMapReady(false);
    };
  }, [pitch, zoom, animateIntro]);

  useEffect(() => {
    if (mapRef.current) {
      mapRef.current.setStyle(STYLE_URLS[basemapMode]);
    }
  }, [basemapMode]);

  useEffect(() => {
    if (overlayRef.current) {
      overlayRef.current.setProps({ layers: layers as never[] });
    }
  }, [layers, mapReady]);

  useEffect(() => {
    if (mapRef.current && mapReady && selectedGround) {
      mapRef.current.easeTo({
        center: [selectedGround.lon, selectedGround.lat],
        duration: 550,
        essential: true,
      });
    }
  }, [selectedGroundId, mapReady]);

  if (webglError) {
    return (
      <div ref={wrapperRef} className={`relative w-full h-full min-h-[520px] bg-map-canvas flex items-center justify-center text-on-primary font-mono text-mono-sm ${className}`}>
        WebGL map error: {webglError}
      </div>
    );
  }

  return (
    <div ref={wrapperRef} className={`relative w-full h-full min-h-[520px] bg-map-canvas ${className}`}>
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {hoverInfo && (() => {
        const road = getRoadCorridor(hoverInfo.ground.ground_id, hoverInfo.ground.name);
        const readiness = evaluateRoadReadiness({
          exposureBand: hoverInfo.ground.exposure_band,
          visibility: hoverInfo.ground.visibility,
          relativeHumidity: hoverInfo.ground.relative_humidity_2m,
          weatherCode: hoverInfo.ground.weather_code,
          flags: hoverInfo.ground.flags,
        });
        return (
          <div
            className="pointer-events-none absolute z-20 bg-map-surface/95 border border-outline/40 px-md py-sm text-on-primary shadow-lg"
            style={{
              left: Math.min(hoverInfo.x + 14, 520),
              top: Math.max(hoverInfo.y - 12, 16),
            }}
          >
            <div className="font-title text-title-sm">{road.roadName}</div>
            <div className="font-mono text-mono-sm text-slate-300 tabular-nums">
              {road.corridorTag} · Res8: {hoverInfo.ground.h3_res8}
            </div>
            <div className="mt-xs flex flex-wrap items-center gap-sm font-mono text-mono-sm tabular-nums">
              <span
                className="px-xs py-0.5 text-white font-semibold"
                style={{ backgroundColor: readiness.hex }}
              >
                {readiness.shortBadge}
              </span>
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
              <span>FOG: {readiness.fog.label}</span>
              <span>{hoverInfo.ground.confidence_tier} CONF</span>
            </div>
            <div className="mt-xs font-mono text-mono-sm text-slate-400">
              PM2.5: {hoverInfo.ground.pm25 != null ? `${Math.round(hoverInfo.ground.pm25)} µg/m³` : 'N/A'} ·{' '}
              Vis: {readiness.fog.visibilityM != null ? `${readiness.fog.visibilityM} m` : 'N/A'}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
