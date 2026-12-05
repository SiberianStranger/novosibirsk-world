/** Horizontal coordinates are centred fractions of the mapped wall span.
 * Vertical coordinates are metres above the model's grade. See the survey record.
 */
export type MeasuredOpening = readonly [u: number, y: number, width: number, height: number];

function row(centres: readonly number[], y: number, width: number, height: number): MeasuredOpening[] {
  return centres.map(u => [u, y, width, height]);
}

export const palaceArches = row([-.094, 0, .100], 6.9, .047, 4.85);
export const palaceDoors = row([-.094, 0, .100], 1.64, .043, 2.82);
const palaceFlanks = [-.345, -.223, .251, .365];
export const palaceWindows = [
  ...row(palaceFlanks, 2.16, .039, 2.18),
  ...row(palaceFlanks, 6.10, .040, 2.13),
];

const schoolUpper = [-.324, -.275, -.230, -.184, -.139, -.089, -.047, -.001, .050, .100, .156, .212, .265, .323, .379, .440];
const schoolMiddle = [-.326, -.277, -.233, -.187, -.143, -.093, -.050, -.004, .047, .097, .152, .210, .265, .320, .375, .434];
const schoolLower = [-.327, -.278, -.235, -.189, -.146, -.095, -.049, -.006, .050, .100, .155, .209, .264, .319, .376, .431];
export const schoolWindows = [
  ...row(schoolUpper, 10.94, .026, 2.03),
  ...row(schoolMiddle, 8.04, .027, 2.06),
  ...row(schoolLower, 5.12, .028, 2.11),
  // The historic picture hides most of the basement and first row behind a fence.
  ...row([-.323, -.276, -.232, -.184, -.139, .105, .160, .216, .270, .327, .385, .438], 2.20, .027, 1.77),
];

export const universityArches = row([-.261, -.131, 0, .130, .258], 7.97, .046, 5.02);
const universityFlanks = [-.418, -.368, .365, .418];
export const universityWindows = [
  ...row(universityFlanks, 2.83, .026, 2.49),
  ...row(universityFlanks, 6.34, .026, 2.62),
];

export const neptuneFins = [-.5, -.389, -.277, -.166, -.055, .056, .166, .278, .388, .5];
export const neptuneSashes = [.24, .45, .66, .83];
export const neptuneRails = [1.02, 3.31, 3.77, 6.12, 6.57, 8.80, 9.20, 11.21];

// Six glazed lights, the double vestibule, and three more lights are visible in the 2020 views.
export const kosmosGlazing = [-.490, -.435, -.373, -.310, -.250, -.183, -.119, -.020, .045, .108, .175];
