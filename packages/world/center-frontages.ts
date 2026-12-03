export interface CenterFrontage {
  id: string;
  address: string;
  height: number;
  stories: number;
  atticHeight: number;
  wall: number;
  trim: number;
  mainEdges: readonly (readonly [number, number])[];
  source: string;
}

// Local X/Z midpoints of the public OSM edges identify the frontages even
// when an import changes the start or winding of a building's outer ring.
// Heights and colors are estimates for the exterior model.
export const centerFrontages = {
  bank: {
    id: 'way/77790917', address: 'Krasny Prospekt 27', height: 22.5, stories: 3, atticHeight: 2.4,
    wall: 0xa44938, trim: 0xb35b49, mainEdges: [[-63.54, -138.73], [-69.04, -108.58], [-102.53,-166.42], [-81.24,-164.39]],
    source: 'https://archportal.nso.ru/upload/iblock/321/kj33xy999egn2kl92ou5m69ft8gg6xhl.pdf',
  },
  business: {
    id: 'relation/339464', address: 'Krasny Prospekt 25', height: 16.4, stories: 4, atticHeight: 1.5,
    wall: 0xc1c0b7, trim: 0xd4d2ca, mainEdges: [[-46.14, -56.83], [-81.29, -70.25]],
    source: 'https://www.welcome-novosibirsk.ru/articles/dostoprimechatelnosti/revushchie-dvadtsatye-kak-novosibirsk-obrel-svoe-litso/',
  },
  cooperative: {
    id: 'way/29110441', address: 'Krasny Prospekt 29', height: 12.4, stories: 3, atticHeight: 1.4,
    wall: 0xb9b8b0, trim: 0xc8c5bc, mainEdges: [[-24.86, -257.90], [-39.49, -220.24], [-50.89, -288.52],
      [-52.54, -238.84], [-43.98, -255.00], [-57.14, -267.42]],
    source: 'https://welcome-novosibirsk.ru/articles/acts/krasnaya-liniya-novosibirska/',
  },
  university: {
    id: 'way/29110443', address: 'Krasny Prospekt 38', height: 19.8, stories: 5, atticHeight: 2.3,
    wall: 0xb7ad9f, trim: 0xd4c7b6,
    mainEdges: [[51.28, -236.85], [31.45, -241.59], [28.81, -268.26], [21.13, -297.06], [37.50, -308.70], [31.05,-249.88], [25.235,-287.775], [23.825,-288.905]],
    source: 'https://archportal.nso.ru/upload/iblock/b7f/b7f10745b710c765dd56f9867f95b450.pdf',
  },
  cityHall: {
    id: 'way/29160127', address: 'Krasny Prospekt 34', height: 24.8, stories: 5, atticHeight: 3.4,
    wall: 0xaba79a, trim: 0xc1bcae, mainEdges: [[89.10, 42.44], [98.90, 2.13]],
    source: 'https://commons.wikimedia.org/wiki/File:Krasny_Avenue_34,_Novosibirsk_(May_2025).jpg',
  },
  chamber: {
    id: 'way/25643039', address: 'Krasny Prospekt 32', height: 16, stories: 3, atticHeight: 3.1,
    wall: 0xc3b49e, trim: 0xd5c6b0, mainEdges: [[124.75, 117.61], [131.82, 138.45], [124.19, 96.11]],
    source: 'https://www.novo-sibirsk.ru/about/for-visitors/attractions/764/',
  },
  northResidence: {
    id: 'way/29187533', address: 'Ordzhonikidze 27', height: 28.8, stories: 9, atticHeight: 0.75,
    wall: 0xa69d90, trim: 0xb8b1a5, mainEdges: [[144.74, -253.78], [142.205, -267.57], [192.395, -269.61]],
    source: 'https://novo-sibirsk.ru/upload/iblock/8cd/docs_byulleten_39_ot_20_maya_2008_goda_file_039_2008.pdf',
  },
  northLink: {
    id: 'way/54046017', address: 'Ordzhonikidze 25', height: 28.8, stories: 9, atticHeight: 0.75,
    wall: 0xa59d91, trim: 0xb6aea3, mainEdges: [[88.46, -247.55], [75.38, -245.16]],
    source: 'https://www.openstreetmap.org/way/54046017',
  },
  southResidence: {
    id: 'way/54046020', address: 'Deputatskaya 38', height: 22.4, stories: 7, atticHeight: 0.85,
    wall: 0x817871, trim: 0x9e9286, mainEdges: [[179.12, -11.39], [181.605, 2.07], [139.82, 2.80]],
    source: 'https://www.spsl.nsc.ru/FullText/konfe/%D0%91%D0%A7_2018_%D0%A2%D0%BE%D0%BC%2013.pdf',
  },
  telecom: {
    id: 'way/61733444', address: 'Ordzhonikidze 18', height: 35, stories: 7, atticHeight: 0.8,
    wall: 0x326f9b, trim: 0xa7bbca, mainEdges: [[-159.825,-170.525],[-120.63,-170.65],[-153.69,-155.50]],
    source: 'https://www.kraspan.ru/company/news/Proekty/Obekty-zavershennogo-stroitelstva-provedena-fotosessiya-administrativno-tekhnicheskogo-zdaniya-OAO-R/',
  },
} as const satisfies Record<string, CenterFrontage>;
