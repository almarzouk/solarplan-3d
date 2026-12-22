// The house on the landing page and its real figures. Built by tools/make-example.mjs and engine/tools/landing_figures.py.
import data from '@/lib/example.json';
import measured from '@/lib/measured.json';
import type { BuildingGeometry, Design, Module, Result } from '@/lib/types';

export const design = data.design as unknown as Design;
export const building = data.building as unknown as BuildingGeometry;
export const figures = data.figures as unknown as Pick<Result, 'kwp' | 'module_count' | 'pv_kwh' | 'load_kwh' | 'autarky' | 'first_year_benefit' | 'payback_years' | 'shading_loss' | 'modules' | 'module_shading' | 'inverter'> & {
  monthly: { pv: number[]; load: number[]; import: number[] };
  weather_years: [number, number];
};
export const moduleSize = { width: 1.134, height: 1.722 };
export const sunnyDay = measured.day;
export const pvgis = measured.pvgis;

const byLoss = [...design.modules].sort((a, b) => figures.module_shading[a.id] - figures.module_shading[b.id]);
export const clearest: Module = byLoss[0];
export const darkest: Module = byLoss[byLoss.length - 1];
