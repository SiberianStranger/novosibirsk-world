import type { Point } from '../world/area';

type Range = readonly [number, number];
export type StationOpening = readonly [left: number, right: number, lights?: number, balcony?: 'open' | 'glazed'];
export type StationCourse = { vertical: Range; openings: readonly StationOpening[] };
export type StationShop = { glass: readonly [number, number, number, number]; sign?: readonly [number, number, number, number]; label?: string; tint?: number; };
export type StationElevation = {
  midpoint: Point;
  reference: number;
  courses: readonly StationCourse[];
  shops?: readonly StationShop[];
  stripPiers?: readonly Range[];
  // Source-plane interval for a façade crossing consecutive footprint edges.
  run?: Range;
};

// Measurements use thousandths of the face from photo left to right and eave
// to plinth, after aligning a street-facing plane. Arcade/door strips and blind
// walls have separate records. Dates and observable limits are in the survey.
const courses = (vertical: readonly Range[], openings: readonly StationOpening[]): StationCourse[] =>
  vertical.map(bounds=>({vertical:bounds,openings}));
const axes = (centres: readonly number[], width: number, lights = 2): StationOpening[] =>
  centres.map(x=>[x-width/2,x+width/2,lights]);

// Source 26. The bands are predominantly glazed, with a different closure
// pattern on each level. The broad masonry joints are separate from mullions.
const bcsCore: StationCourse[] = [
  {vertical:[57,121],openings:[[11,173,10],[176,336,11],[340,504,11],[508,676,11],[680,837,10],[841,992,10]]},
  {vertical:[163,227],openings:[[11,167,10],[171,334,11],[340,503,10],[506,674,10],[678,839,11],[843,991,10]]},
  {vertical:[269,334],openings:[[11,80,4],[84,172,6],[176,333,10],[337,502,12],[506,673,11],[677,838,11],[842,991,10]]},
  {vertical:[376,442],openings:[[11,168,10],[172,335,11],[339,505,11],[509,674,10],[678,837,10],[841,991,10]]},
  {vertical:[483,550],openings:[[10,168,10],[171,331,10],[335,500,10],[504,671,11],[675,837,10],[841,992,10]]},
  {vertical:[592,661],openings:[[10,168,10],[171,332,10],[337,500,10],[504,670,10],[674,838,10],[842,991,10]]},
  {vertical:[703,772],openings:[[10,168,8],[172,334,11],[338,502,11],[506,675,8],[679,838,9],[842,991,8]]},
];
const bcsShops: StationShop[] = [
  {glass:[18,811,208,975]},
  {glass:[210,838,380,975],sign:[210,779,380,835],label:'In love',tint:0xc5c3bb},
  {glass:[382,831,497,975],sign:[382,779,497,829],label:'КОФЕ БРЮТ',tint:0x1c3553},
  {glass:[502,831,649,975],sign:[502,779,649,829],label:'КУЛИКОВСКИЙ',tint:0x563545},
  {glass:[651,834,757,975],sign:[651,779,757,832],label:'KUZINA',tint:0x273630},
  {glass:[759,834,884,975],sign:[759,779,884,832],label:'ИКОРНАЯ ЛАВКА',tint:0x214567},
  {glass:[885,834,987,975],sign:[885,779,987,832],label:'Monro',tint:0xb94139},
];
const bcsReturn = courses([[65,123],[173,231],[283,341],[393,451],[505,565],[618,678],[731,791]],[
  [16,86,5],[91,177,5],[181,271,6],[276,365,6],[370,460,6],[465,557,6],
  [562,650,6],[655,748,6],[753,842,6],[847,930,6],[936,990,4],
]);
const bcsReturnShops: StationShop[] = [
  {glass:[14,859,104,984],sign:[17,820,95,852],label:'Monro',tint:0xa63741},
  {glass:[128,860,282,985],sign:[128,820,282,856],label:'Marmalato',tint:0x897051},
  {glass:[285,860,399,985],sign:[304,820,379,856],label:'САД КОФЕ',tint:0x575844},
  {glass:[401,863,538,988]}, {glass:[569,870,685,983]}, {glass:[702,866,828,986]}, {glass:[832,864,981,985]},
];

const hotelWindowLevels = [
  [70,95],[112,137],[154,179],[197,222],[239,265],[281,307],[323,350],[365,392],
  [408,434],[452,478],[495,521],[538,565],[581,609],[625,653],[670,697],[713,741],
  [756,786],[800,830],[844,874],[889,919],
] as const;
const hotelFront: readonly StationCourse[] = [
  ...courses(hotelWindowLevels,[[12,32,2],[77,125,2],[167,216,2],[264,316,2],[365,415,2],[470,517,2],
    [570,621,2],[669,721,2],[769,823,2],[871,921,2],[962,991,2]]),
  ...courses([[28,41]],axes([27,59,91,123,155,188,221,253,286,320,353,386,419,452,
    486,519,552,585,618,651,684,717,750,783,816,849,882,914,945,976],13,1)),
];
const hotelEnd: readonly StationCourse[] = courses(hotelWindowLevels, [[410,520,1]]);

const masonryAxes = [20,63,102,144,186,229,270,314,358,401,444,487,
  529,573,615,659,703,746,789,832,875,918,961];
const house15: readonly StationCourse[] = [
  ...courses([[90,155],[202,268],[315,382],[430,500],[548,620],[677,751]],axes(masonryAxes,23)),
  ...courses([[810,884]],axes(masonryAxes.filter(x=>x<444||x>529),24)),
];
const house13: readonly StationOpening[] = [
  [26,64,2],[82,234,5,'glazed'],[257,291,2],[312,345,2],
  [369,410,2],[439,554,4,'open'],[576,607,2],[635,669,2],
  [690,727,2],[748,878,5,'glazed'],[903,935,2],[951,980,2],
];
const house13Street = [
  ...courses([[77,119],[170,212],[263,305],[356,398],[449,491],[542,584],[635,677],[728,770]],house13),
  ...courses([[811,852]],axes([44,124,212,276,327,390,465,534,590,651,704,779,852,922,967],33)),
];

const rzd14Axes = [49,143,235,327,419,511,603,696,787,880,963];
const rzd14: readonly StationCourse[] = [
  ...courses([[79,152],[223,297],[381,460],[532,613],[687,766]],axes(rzd14Axes,56,3)),
  ...courses([[839,899]],axes([49,143,235,327,419,511,603,696,787,880,963],47,3)),
];
const rzd14Piers = [[368,390],[462,485],[556,579],[647,673],[741,768],[834,858],[923,944]] as const;
const rzd12: readonly StationCourse[] = [
  ...courses([[116,187],[268,342],[421,495],[573,651],[722,796]],axes([79,235,394,561,724,892],100,3)),
  ...courses([[865,945]],axes([78,235,394,561,724,892],100,3)),
];

const brickLevels = [[143,198],[266,322],[389,447],[516,574],[641,701],[765,823]] as const;
const brickMid = courses(brickLevels,axes([35,95,157,227,286,345,415,475,541,608,676,748,816,883,963],32));
const brickWest = courses(brickLevels,axes([46,149,243,355,468,576,688,809,927],57));
const brickEast = courses(brickLevels,axes([47,153,260,375,478,588,694,805,913],57));

const northernTerraceRows = [[92,137],[188,234],[285,331],[382,429],[479,527],[577,625],[674,722],[771,819]] as const;
const terraceA: readonly StationOpening[] = [
  [18,80,3,'glazed'],[97,126,2],[139,169,2],[181,219,2],[233,300,4,'glazed'],
  [318,347,2],[361,390,2],[412,480,4,'glazed'],[495,527,2],[541,568,2],
  [583,650,4,'glazed'],[663,696,2],[709,738,2],[750,815,4,'glazed'],
  [828,858,2],[874,904,2],[918,981,4,'glazed'],
];
const terraceB: readonly StationOpening[] = [
  [16,85,4,'glazed'],[97,128,2],[141,172,2],[184,215,2],[229,294,4,'glazed'],
  [307,337,2],[349,380,2],[394,461,4,'glazed'],[474,505,2],[519,548,2],
  [563,593,2],[607,677,4,'glazed'],[690,721,2],[733,764,2],[778,844,4,'glazed'],
  [857,886,2],[899,932,2],[944,988,3,'glazed'],
];
const towerRows = [[70,106],[144,180],[218,254],[291,328],[365,402],[438,475],
  [512,549],[585,622],[659,696],[733,769],[806,843],[880,916],[954,988]] as const;
const towerWindows = [[112,219,2],[337,466,2],[672,799,2]] as const;

const plazaHouse = courses([[96,158],[243,308],[392,458],[542,609],[692,758],[834,904]],
  axes([51,148,247,348,447,549,650,748,849,950],40,2));
const chelyuskintsevCorner = courses([[165,709]],[[97,151,1],[214,271,1],[335,395,1],[473,530,1],[602,661,1],[744,806,1],[877,934,1]]);
const chelyuskintsevWing = courses([[94,158],[269,334],[444,509],[619,684],[790,860]],
  axes([37,105,174,243,313,382,453,522,593,661,730,799,867,935],29));

export const stationElevationMeasurements: Readonly<Record<string, readonly StationElevation[]>> = {
  '256315024':[
    {midpoint:[-264.97,-205.62],reference:26,courses:bcsCore,shops:bcsShops},
    {midpoint:[-281.965,-240.975],reference:28,courses:bcsReturn,shops:bcsReturnShops,run:[0,288]},
    {midpoint:[-318.995,-253.695],reference:28,courses:bcsReturn,shops:bcsReturnShops,run:[288,1000]},
    {midpoint:[-370.40,-255.96],reference:30,courses:courses([[103,150],[228,286],[360,421],[493,552],[626,685],[758,818]],
      [[26,197,10],[213,397,10],[412,596,10],[609,795,10],[807,984,10]])},
  ],
  '53060222':[{midpoint:[-365.66,-269.52],reference:30,courses:[],shops:[
    {glass:[22,470,433,982],sign:[182,517,327,641],label:'DOSKI',tint:0x344951},
    {glass:[448,468,981,982],sign:[544,516,825,704],label:'PEOPLE’S',tint:0x392b2b},
  ]}],
  '29110344':[{midpoint:[-428.425,-289.895],reference:30,courses:rzd14,stripPiers:rzd14Piers}],
  '52078726':[{midpoint:[-421.295,-260.45],reference:30,courses:[
    ...courses([[110,1000]],[[13,811,18],[825,989,4]]),
    ...courses([[45,79]],axes([71,177,281,388,495,604,717,828,936],20,1)),
  ]}],
  '124087636':[{midpoint:[-458.625,-354.395],reference:34,courses:house15}],
  '124087635':[
    {midpoint:[-539.355,-384.835],reference:35,courses:house13Street},
    {midpoint:[-573.11,-404.55],reference:35,courses:[]},
  ],
  '476207207':[{midpoint:[-574.62,-324.70],reference:32,courses:rzd12}],
  '52078698':[
    {midpoint:[-775.08,-382.66],reference:38,courses:brickWest},
    {midpoint:[-732.10,-359.505],reference:38,courses:brickMid},
    {midpoint:[-682.345,-351.275],reference:38,courses:brickEast},
  ],
  '48119749':[{midpoint:[-713.46,-389.315],reference:38,courses:[],shops:[
    {glass:[11,459,170,983]},
    {glass:[183,464,372,981],sign:[211,178,355,349],label:'Bonanza',tint:0x303238},
    {glass:[385,472,490,985],sign:[392,267,487,458],label:'СЧАСТЛИВЫЙ ВЗГЛЯД',tint:0xc1bfad},
    {glass:[502,471,625,981],sign:[508,270,621,459],label:'BellaMia',tint:0x685253},
    {glass:[631,473,744,987],sign:[631,268,743,461],label:'Milavitsa',tint:0x963638},
    {glass:[751,475,897,987],sign:[751,269,896,463],label:'ПЛАНЕТА ЗДОРОВЬЯ',tint:0x8f453d},
    {glass:[902,476,985,983]},
  ]}],
  '121153866':[
    {midpoint:[-1018.24,-555.93],reference:39,courses:courses(northernTerraceRows,terraceA)},
    {midpoint:[-912.77,-519.39],reference:39,courses:courses(northernTerraceRows,terraceB)},
    {midpoint:[-823.05,-488.305],reference:39,courses:courses(northernTerraceRows,terraceA)},
  ],
  '52078716':[{midpoint:[-875.63,-410.39],reference:42,courses:courses(towerRows,towerWindows)}],
  '52078707':[{midpoint:[-957.56,-438.32],reference:41,courses:courses(towerRows,towerWindows)}],
  '52078693':[{midpoint:[-1042.92,-468.19],reference:40,courses:courses(towerRows,towerWindows)}],
  '52078702':[{midpoint:[-918.42,-429.50],reference:42,courses:courses(towerRows.slice(2),axes([72,214,353,492,631,773,916],56))}],
  '52078692':[{midpoint:[-999.95,-460.50],reference:40,courses:courses(towerRows.slice(2),axes([79,216,355,494,631,773,911],54))}],
  '52078495':[{midpoint:[-1100.81,-492.70],reference:40,courses:courses(towerRows.slice(2),axes([65,160,257,354,451,547,644,744,841,936],43))}],
  '52078700':[{midpoint:[-927.01,-463.52],reference:42,courses:[],shops:[
    {glass:[21,472,268,974]},{glass:[281,479,527,981]},{glass:[541,481,723,980]},{glass:[736,481,872,983]},
  ]}],
  '45017416':[{midpoint:[-1108.42,-523.20],reference:40,courses:[],shops:[
    {glass:[104,488,260,973]},{glass:[288,490,446,977]},{glass:[474,490,638,977]},
  ]}],
  '89459496':[
    {midpoint:[-1260.115,-685.77],reference:44,courses:hotelFront},
    {midpoint:[-1270.09,-715.93],reference:43,courses:hotelEnd},
  ],
  '121153930':[{midpoint:[-1273.45,-671.67],reference:44,courses:[],shops:[
    {glass:[14,351,420,980]}, {glass:[433,454,703,982]}, {glass:[711,455,982,983]},
  ]}],
  '45017420':[{midpoint:[-1358.59,-560.90],reference:45,courses:plazaHouse}],
  '48119746':[{midpoint:[-1383.65,-800.88],reference:50,courses:chelyuskintsevCorner}],
  '48119748':[{midpoint:[-1341.41,-834.66],reference:50,courses:chelyuskintsevWing}],
};

export function measuredStationElevation(id: string, a: Point, b: Point) {
  return stationElevationMeasurements[id.slice(4)]?.find(({midpoint:[x,z]})=>
    Math.hypot((a[0]+b[0])/2-x,(a[1]+b[1])/2-z)<.08);
}
