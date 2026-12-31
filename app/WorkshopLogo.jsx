import React from 'react'
import {fox, letters, logoWidth, logoHeight, wordTransform} from './brand.js'

function Shapes({paths}) {
  return paths.map(([fill,d],i)=><path key={i} fill={fill} d={d}/>)
}

export function Fox() {
  return <Shapes paths={fox}/>
}

export function WorkshopLogo() {
  return <svg className="workshop-logo" viewBox={`0 0 ${logoWidth} ${logoHeight}`} role="img" aria-label="STI3D">
    <Fox/>
    <g transform={wordTransform}><Shapes paths={letters}/></g>
  </svg>
}
