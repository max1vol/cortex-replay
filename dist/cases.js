export const cases = Object.freeze({
  'SIM-014': { name: 'Entry obstruction', obstacle: { x: 332, y: 193, radius: 20 } },
  'SIM-015': { name: 'Open workspace', obstacle: { x: 342, y: 275, radius: 20 } },
  'SIM-016': { name: 'Target obstruction', obstacle: { x: 367, y: 211, radius: 20 } },
});

export const defaultCase = 'SIM-014';

export function isCase(id) {
  return typeof id === 'string' && Object.hasOwn(cases, id);
}
