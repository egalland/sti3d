// Tracés communs à l’interface et à l’enseigne de la galerie.
export const orange = '#ff4c12'
const fold = '#c73504'
export const fox = [
  [fold, 'M139 92V1l62 66-11 27Z'],
  [fold, 'M147 190c0 26-2 43-10 61l67-41Z'],
  [fold, 'M243 142v207l71-131-20-52Z'],
  [fold, 'M1 406q31 33 84 32V332L5 380Z'],
  ['#fff', 'M73 184l74 15c37 8 61 24 61 55l-124 93v103l129-29 31-94V156l-56-20-130 21Z'],
  [orange, 'M49 159l53-23 27-42q2-4 9-6l52-17-2-71c32 35 89 109 103 131 12 19 18 55 23 87-10-25-48-46-105-67-18-8-74-1-137 14-6 2-6 15 1 17l69 13c23 5 38 9 51 18l-46-12-75-16Z'],
  ['#fff', 'M128 142l9-20 36-1Z'],
  [orange, 'M186 211c32 15 44 61 14 78L88 352C54 370 23 394 0 414v-41c0-35 22-62 57-83 43-24 96-51 129-79Z'],
  [fold, 'M112 428c37-46 93-100 135-100 32 0 82 13 113 22l-5 9Z'],
  ['#fff', 'M4 409q46 37 100 23l136-45-148 82Z'],
  [orange, 'M0 404c19 25 51 44 81 44 46 0 125-63 279-98l-57 127c-7 16-27 43-42 43H78c-26 0-78-36-78-62Z']
]

// Les deux tracés comprennent respectivement STI et 3D.
export const letters = [
  ['currentColor', 'M0 124V90h82V78H31Q0 78 0 51V27Q0 0 30 0h95v32H43v13h52q32 0 32 27v25q0 27-30 27ZM131 0h110v32h-35v92h-40V32h-35ZM250 0h40v124h-40Z'],
  [orange, 'M301 0h83q30 0 30 27v12q0 14-13 20 14 5 14 23v14q0 28-30 28h-84V90h72V77h-50V45h50V32h-72ZM425 0h86q35 0 35 32v60q0 32-35 32h-86ZM465 32v58h37q3 0 3-3V35q0-3-3-3Z']
]
export const textX = 434, textY = 120.5, textScale = 2.25
export const wordTransform = 'translate('+textX+' '+textY+') scale('+textScale+')'
export const logoWidth = 1663
export const logoHeight = 520
