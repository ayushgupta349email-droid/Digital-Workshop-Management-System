export interface TapBuilderChipConfig {
  sizes: string[];
  types: string[];
  lengthUnits: string[];
  fittings: string[];
  quickQtys: string[];
  units: string[];
}

export const DEFAULT_CHIP_CONFIG: TapBuilderChipConfig = {
  sizes: ['1/4"', '5/16"', '3/8"', '1/2"', '5/8"', '3/4"', '1"', '1-1/4"', '1-1/2"', '2"'],
  types: [
    'R1',
    'R2',
    'R4',
    'LPG hose',
    'PTFE',
    'Braided hose',
    'Hex nipple',
    'Hand fitting',
    'Elbow',
    'Coupling',
    'Adapter',
    'Tee',
    'Pipe repair',
    'Crimping',
  ],
  lengthUnits: ['mm', 'ft', 'mtr', 'inch'],
  fittings: [
    'BSP F/F',
    'BSP M/F',
    'BSP M/M',
    'JIC F/F',
    'JIC M/F',
    'NPT M/M',
    'ORFS F/F',
    '90° Bend',
    '45° Bend',
    'Banjo',
    'Straight',
    'Ferrule',
  ],
  quickQtys: ['1', '2', '3', '4', '5', '6', '10'],
  units: ['pcs', 'job', 'set', 'mtr', 'ft', 'kg'],
};

const STORAGE_KEY = 'wms_tap_builder_chips_v1';

export function loadChipConfig(): TapBuilderChipConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CHIP_CONFIG;
    const parsed = JSON.parse(raw) as Partial<TapBuilderChipConfig>;
    return {
      sizes: Array.isArray(parsed.sizes) && parsed.sizes.length ? parsed.sizes : DEFAULT_CHIP_CONFIG.sizes,
      types: Array.isArray(parsed.types) && parsed.types.length ? parsed.types : DEFAULT_CHIP_CONFIG.types,
      lengthUnits:
        Array.isArray(parsed.lengthUnits) && parsed.lengthUnits.length
          ? parsed.lengthUnits
          : DEFAULT_CHIP_CONFIG.lengthUnits,
      fittings: Array.isArray(parsed.fittings) && parsed.fittings.length ? parsed.fittings : DEFAULT_CHIP_CONFIG.fittings,
      quickQtys:
        Array.isArray(parsed.quickQtys) && parsed.quickQtys.length
          ? parsed.quickQtys
          : DEFAULT_CHIP_CONFIG.quickQtys,
      units: Array.isArray(parsed.units) && parsed.units.length ? parsed.units : DEFAULT_CHIP_CONFIG.units,
    };
  } catch {
    return DEFAULT_CHIP_CONFIG;
  }
}

export function saveChipConfig(config: TapBuilderChipConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

export function resetChipConfig(): TapBuilderChipConfig {
  localStorage.removeItem(STORAGE_KEY);
  return DEFAULT_CHIP_CONFIG;
}

/**
 * Formats tapped chips into the exact workshop copy notation:
 * - Size + Type + Length + Fitting: `5/16" LPG hose x 1500mm long x 5/16" BSP F/F`
 * - Size + Type (no length/fitting): `3/4" hex nipple`
 * - Size + Fitting only: `1/2" x hand fitting`
 */
export function buildHydraulicItemName(params: {
  size?: string;
  itemType?: string;
  length?: string;
  lengthUnit?: string;
  fitting?: string;
  endSize?: string;
}): string {
  const parts: string[] = [];
  const size = params.size?.trim() || '';
  const type = params.itemType?.trim() || '';
  const length = params.length?.trim() || '';
  const lengthUnit = params.lengthUnit?.trim() || 'mm';
  const fitting = params.fitting?.trim() || '';
  const endSize = params.endSize?.trim() || size;

  if (size && type) {
    parts.push(`${size} ${type}`);
  } else if (size) {
    parts.push(size);
  } else if (type) {
    parts.push(type);
  }

  if (length) {
    parts.push(`${length}${lengthUnit} long`);
  }

  if (fitting) {
    parts.push(endSize && !fitting.toLowerCase().includes(endSize.toLowerCase()) ? `${endSize} ${fitting}` : fitting);
  }

  return parts.join(' x ').trim();
}
