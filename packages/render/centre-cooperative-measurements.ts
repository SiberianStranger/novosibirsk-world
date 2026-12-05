import type { FacadeRect } from './centre-stone-facades';

type Pair = readonly [number, number];
type Shop = { opening: FacadeRect; steps?: boolean; sill?: boolean; signs?: readonly FacadeRect[] };
export type OrielSurvey = {
  outline: readonly Pair[];
  head: number;
  foot: number;
  panes: readonly (readonly FacadeRect[])[];
};

// Pixel cuts in the published rectifications of owner catalogue 17 and 04.
// Bounds delimit the actual glass or door frame. Each source rectangle maps
// to the same-sized model rectangle, including the original transom art.
export const cooperativeAvenue = {
  source: 'coop-avenue', size: [1152, 355] as const, center: [192, 966] as Pair, wingTop: 65,
  piers: [[389,407], [462,480], [535,553], [609,626], [682,699], [753,770]] as Pair[],
  firstOfficeFloor: [
    [32,185,66,244], [153,185,182,246], [342,181,385,244], [417,181,458,244],
    [491,181,532,245], [564,181,606,245], [636,182,678,246], [707,182,749,245],
    [779,182,820,245], [975,185,1006,247], [1087,185,1118,247],
  ] as FacadeRect[],
  secondOfficeFloor: [
    [32,99,66,154], [151,99,183,155], [342,73,385,162], [416,73,458,162],
    [489,72,530,162], [562,73,604,162], [633,73,675,162], [705,72,747,162],
    [777,72,819,162], [973,99,1006,155], [1087,99,1119,155],
  ] as FacadeRect[],
  shops: [
    { opening:[34,269,68,339], sill:true, signs:[[42,274,65,289]] },
    { opening:[92,268,128,339], sill:true, signs:[[98,273,123,291],[100,314,126,336]] },
    { opening:[150,268,185,339], sill:true, signs:[[157,274,180,289]] },
    { opening:[230,272,304,353], steps:true },
    { opening:[339,269,386,340] },
    { opening:[412,268,461,338], sill:true, signs:[[424,311,450,324]] },
    { opening:[485,268,534,338], sill:true, signs:[[488,272,532,287]] },
    { opening:[558,269,605,353] },
    { opening:[630,267,680,338], sill:true, signs:[[631,269,679,292]] },
    { opening:[703,267,751,338], sill:true, signs:[[704,269,750,292]] },
    { opening:[775,269,822,338], signs:[[786,270,812,292]] },
    { opening:[853,272,928,353], steps:true },
    { opening:[973,270,1008,339], sill:true, signs:[[978,274,1003,288]] },
    { opening:[1031,270,1066,339], sill:true, signs:[[1036,274,1062,288]] },
    { opening:[1087,270,1121,339], sill:true, signs:[[1091,273,1118,287]] },
  ] as Shop[],
  oriels: [
    { outline:[[224,.23],[237,.76],[259,.97],[281,.79],[300,.23]], head:44, foot:249, panes:[
      [[229,59,236,87],[229,98,236,154],[230,181,237,242]],
      [[239,57,256,86],[239,95,257,152],[240,180,257,243]],
      [[261,57,278,87],[261,96,278,152],[261,180,278,243]],
      [[282,61,297,88],[282,99,296,154],[282,181,296,243]],
    ] },
    { outline:[[855,.23],[871,.77],[890,1.0],[913,.79],[934,.23]], head:43, foot:249, panes:[
      [[859,62,868,88],[859,99,869,154],[859,181,869,243]],
      [[873,58,887,86],[873,96,887,152],[873,179,887,243]],
      [[892,58,910,86],[892,96,910,152],[892,179,910,243]],
      [[915,61,929,88],[915,98,928,154],[914,181,928,244]],
    ] },
  ] as OrielSurvey[],
  cap:249,
};

export const cooperativeSquare = {
  source:'coop-square', size:[896,366] as const, center:[88,756] as Pair, wingTop:31,
  piers:[[291,324],[398,431],[505,539]] as Pair[],
  firstOfficeFloor:[
    [31,164,76,242], [228,164,285,243], [336,164,391,244], [440,165,497,244],
    [547,165,604,244], [777,169,837,248],
  ] as FacadeRect[],
  secondOfficeFloor:[
    [32,73,76,158], [228,71,285,146], [336,71,391,146], [442,71,498,146],
    [549,72,605,147], [777,72,837,146],
  ] as FacadeRect[],
  shops:[
    { opening:[19,269,82,364] },
    { opening:[100,265,115,349] }, { opening:[121,266,158,359], signs:[[127,290,157,309]] },
    { opening:[171,263,193,350] },
    { opening:[219,261,289,346], signs:[[238,266,263,291]] },
    { opening:[325,259,390,345], signs:[[341,264,370,291],[343,316,369,336]] },
    { opening:[435,263,504,347], signs:[[454,268,482,295]] },
    { opening:[541,264,611,349], signs:[[562,269,590,296],[562,316,591,343]] },
    { opening:[635,270,654,348], signs:[[638,299,652,342]] },
    { opening:[665,270,697,365], signs:[[669,276,694,300]] },
    { opening:[710,269,726,351], signs:[[710,303,723,343]] },
    { opening:[771,270,842,356], signs:[[773,271,841,302]] },
  ] as Shop[],
  oriels:[
    { outline:[[96,.23],[118,.83],[165,.83],[199,.23]], head:51, foot:244, panes:[
      [[104,69,116,144],[104,167,116,239]],
      [[123,71,161,145],[123,166,161,239]],
      [[169,71,193,146],[170,163,193,241]],
    ] },
    { outline:[[633,.23],[656,.82],[701,.82],[733,.23]], head:50, foot:246, panes:[
      [[638,70,652,145],[638,168,651,243]],
      [[663,70,696,146],[663,166,696,243]],
      [[705,71,726,146],[705,168,726,243]],
    ] },
  ] as OrielSurvey[],
  cap:246,
};
