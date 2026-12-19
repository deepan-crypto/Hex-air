import type { Persona } from '../types/hexair';

export interface RoadCorridorMeta {
  groundId: string;
  roadName: string;
  corridorTag: string;
  stretch: string;
  provenance: 'SIMULATED_CURATED';
}

export const ROAD_CORRIDOR_LIST: RoadCorridorMeta[] = [
  {
    groundId: 'lodhi_gardens',
    roadName: 'Outer Ring Road · IIT Gate – Chirag Delhi',
    corridorTag: 'Flyover / South',
    stretch: 'IIT Gate to Chirag Delhi Flyover',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'nehru_park',
    roadName: 'Outer Ring Road · Vikaspuri – Peera Garhi',
    corridorTag: 'Elevated / West',
    stretch: 'Vikaspuri Elevated to Peera Garhi',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'india_gate_lawns',
    roadName: 'Outer Ring Road · Nehru Place – Okhla',
    corridorTag: 'Arterial / South-East',
    stretch: 'Nehru Place Flyover to Okhla NSIC',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'talkatora_garden',
    roadName: 'Outer Ring Road · Majnu Ka Tila – Burari',
    corridorTag: 'River-Belt / North',
    stretch: 'Majnu Ka Tila to Burari Chowk',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'siri_fort_sports',
    roadName: 'Outer Ring Road · Vasant Vihar – RK Puram',
    corridorTag: 'Arterial / South-West',
    stretch: 'Vasant Vihar Flyover to RK Puram Sec 2',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'feroz_shah_kotla',
    roadName: 'Ring Road · Sarai Kale Khan – Ashram',
    corridorTag: 'High-Traffic / Central-East',
    stretch: 'Sarai Kale Khan ISBT to Ashram Chowk',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'roshanara_club_ground',
    roadName: 'Barapullah Elevated Road · JLN Stadium',
    corridorTag: 'Elevated / Central',
    stretch: 'JLN Stadium Ramp to INA Exit',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'yamuna_sports_complex',
    roadName: 'DND Corridor · Ashram – Noida Link',
    corridorTag: 'Expressway / Yamuna Belt',
    stretch: 'Ashram Approach to Yamuna Toll',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'sanjay_lake_park',
    roadName: 'Mathura Road · Bhairon Marg',
    corridorTag: 'Central Arterial',
    stretch: 'Bhairon Marg T-Point to Pragati Maidan',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'jahanpanah_city_forest',
    roadName: 'ITO Junction Corridor',
    corridorTag: 'Central Bottleneck',
    stretch: 'ITO Vikas Marg to Tilak Bridge',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'dwarka_sector11_park',
    roadName: 'S.P. Mukherjee Marg',
    corridorTag: 'Old Delhi Arterial',
    stretch: 'Kashmere Gate to Fatehpuri Crossing',
    provenance: 'SIMULATED_CURATED',
  },
  {
    groundId: 'tau_devi_lal_gurugram',
    roadName: 'Old Yamuna Bridge – Shastri Park',
    corridorTag: 'River-Crossing / East',
    stretch: 'Loha Pul Deck to Shastri Park Loop',
    provenance: 'SIMULATED_CURATED',
  },
];

const CORRIDOR_BY_ID: Record<string, RoadCorridorMeta> = Object.fromEntries(
  ROAD_CORRIDOR_LIST.map((item) => [item.groundId, item]),
);

export function getRoadCorridor(groundId: string, fallbackName?: string): RoadCorridorMeta {
  const found = CORRIDOR_BY_ID[groundId];
  if (found) return found;
  const cleanName = fallbackName || groundId;
  return {
    groundId,
    roadName: cleanName,
    corridorTag: 'Delhi NCR Corridor',
    stretch: cleanName,
    provenance: 'SIMULATED_CURATED',
  };
}

export function shortCorridorLabel(roadName: string): string {
  const parts = roadName.split('·').map((s) => s.trim());
  if (parts.length > 1) return parts[1];
  return roadName.slice(0, 26);
}

const CODE_UI_LABELS: Record<string, string> = {
  NO_ELDER_SEATING: 'NO_SAFE_PULLOVER',
  UNEVEN_SURFACE: 'ROUGH_ROAD_OR_SHOULDER',
  NO_PITCH: 'RESTRICTED_LANE_INFO',
  NO_LIGHTING: 'LOW_STREET_LIGHTING',
  NO_SEATING_OR_UNEVEN: 'NO_SAFE_PULLOVER_OR_SHOULDER',
  NO_PITCH_OR_LIGHTS: 'RESTRICTED_LANE_OR_LOW_LIGHTING',
  'SEATING_YES · FLAT_PATH': 'SAFE_PULLOVER · PAVED_SHOULDER',
};

export function mapRoadCodeLabel(rawCode: string): { label: string; rawCode: string } {
  const mapped = CODE_UI_LABELS[rawCode];
  if (mapped) {
    return { label: mapped, rawCode };
  }
  return { label: rawCode, rawCode };
}

export function getPersonaUiMeta(persona: Persona): {
  label: string;
  shortLabel: string;
  radiusLabel: string;
  windowLabel: string;
} {
  if (persona === 'cricket') {
    return {
      label: 'Car / Highway (2h)',
      shortLabel: 'Car / Highway (2h peak)',
      radiusLabel: '10.0 km',
      windowLabel: '2-hour window peak [t, t+1]',
    };
  }
  return {
    label: 'Walk / 2-Wheeler',
    shortLabel: 'Walk / 2-Wheeler',
    radiusLabel: '3.0 km',
    windowLabel: 'Current target hour',
  };
}
