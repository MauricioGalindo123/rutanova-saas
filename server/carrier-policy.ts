import type { Env } from './types';

type CarrierEnvironment = Pick<Env, 'OLVA_ENABLED'>;

/** The reference seed and historic orders never enable a new carrier by themselves. */
export const olvaEnabled = (env: CarrierEnvironment): boolean => env.OLVA_ENABLED === 'true';
export const isCarrierEnabled = (env: CarrierEnvironment, carrierId: string): boolean =>
  carrierId !== 'olva' || olvaEnabled(env);
export const enabledCarrierIds = (env: CarrierEnvironment, ids: string[]): string[] =>
  ids.filter((id) => isCarrierEnabled(env, id));

/** Only trusted, source-defined column names may be passed here. */
export const carrierVisibilitySql = (env: CarrierEnvironment, column: string): string =>
  olvaEnabled(env) ? '1=1' : column + "<>'olva'";
