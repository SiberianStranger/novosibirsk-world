import type { AircraftState } from '../../../packages/simulation/aircraft';

export const flightLabels = {
  ru: { enter:'Сесть в Ми-2', exit:'Выйти из Ми-2', denied:'Обе двери перекрыты',
    blocked:'Под вертолётом препятствие. Сместитесь в сторону.',
    start:'Запуск', stop:'Остановить', up:'Подъём', down:'Снижение', left:'Влево', right:'Вправо',
    rotor:'Винт', m:'м', kmh:'км/ч', keys:'I — двигатели, W/S и A/D — наклон, Z/X — разворот, Shift/Ctrl — вверх и вниз, стрелки — камера, E — выход или прыжок' },
  en: { enter:'Board Mi-2', exit:'Leave Mi-2', denied:'Both doors obstructed',
    blocked:'Landing obstructed. Move sideways to clear ground.',
    start:'Start', stop:'Stop', up:'Climb', down:'Descend', left:'Yaw left', right:'Yaw right',
    rotor:'Rotor', m:'m', kmh:'km/h', keys:'I engines, W/S and A/D cyclic, Z/X yaw, Shift/Ctrl climb and descend, arrows orbit, E exit or jump' },
};
export function flightReadout(s:AircraftState, floor:number, locale:'en'|'ru') {
  const l=flightLabels[locale];
  return [locale==='ru'?'Ми-2':'Mi-2',Math.round((s.y-floor))+' '+l.m,
    Math.round(3.6*Math.hypot(s.velocityX,s.velocityZ))+' '+l.kmh,l.rotor+' '+Math.round(100*s.rpm)+'%'].join('  ·  ');
}
