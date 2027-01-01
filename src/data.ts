// Where each project sits on the map. The words live in index.html,
// so the page reads fine with scripting off.
export type Hold = { id: string; label: string; at: [number, number] };

export const holds: Hold[] = [
  { id: 'govresolve', label: 'GovResolve', at: [-2.6, -4.4] },
  { id: 'provenance', label: 'Provenance', at: [2.4, -2.2] },
  { id: 'pharmsignals', label: 'PharmSignals', at: [-3.1, 0.6] },
  { id: 'sovereign', label: 'Sovereign', at: [1.5, 2.2] },
  { id: 'intervue', label: 'Intervue', at: [-1.2, 4.2] },
  { id: 'erp', label: 'Hari Krupa', at: [3.0, 5.6] },
];
