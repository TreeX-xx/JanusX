import { outfitColors } from '../../../../shared/theme/janus-artwork'
import type { CSSProperties } from 'react'
import { isCustomJanusId, type BuiltinJanusOutfit, type JanusOutfit } from '../../../../shared/ipc/theme'
import './JanusCharacterOutfits.css'
import './JanusChristmasTree.css'

export type SpecialOutfit = Exclude<BuiltinJanusOutfit, 'original'>

export const outfitBackplates = {
  tree: outfitColors.treeBack, kid: outfitColors.kidBack, asuka: outfitColors.pilotBack,
} satisfies Record<SpecialOutfit, string>

export function backplateStyle(outfit: JanusOutfit, color?: string | null, accent?: string) {
  const fill = color ?? (isCustomJanusId(outfit) ? accent : outfit === 'original' ? undefined : outfitBackplates[outfit])
  return fill ? { '--janus-backplate-color': fill } as CSSProperties : undefined
}

// Note: .agents/notes/workbench/island/ideas/janus-functional-character.md
// The same piece of artwork stays on the dock when the face moves into chat.
export function OutfitBackplate({ outfit }: { outfit: SpecialOutfit }) {
  if (outfit === 'kid') return <g>
    <rect x="7" y="7.5" width="33.8" height="24.4" rx="1.6" fill="var(--janus-backplate-color)" stroke={outfitColors.kidRim} strokeWidth="1.05"/>
    <rect x="8.8" y="9.3" width="30.2" height="20.8" rx=".5" fill="none" stroke={outfitColors.kidInset} strokeWidth=".6"/>
  </g>
  if (outfit === 'asuka') return <g>
    <path d="M9.6 6.7h19.1l5.5 2.5 6.5 5.4 1.1 12.1-4.1 5.4-24.3.5-5.6-4.8-1.2-17Z"
      fill="var(--janus-backplate-color)" stroke={outfitColors.pilotRim} strokeWidth="1.05"/>
    <path d="m34.4 11.4 4.7 4.2.2 2.8-4.2-3.8Z" fill={outfitColors.pilotCorner}/>
  </g>
  return <g>
    <path d="M13 17 33 14.6l6.7 3.7 1.6 17.8q.25 2.2-2 2.6l-24.9 2.9Z" fill="var(--janus-backplate-color)" stroke={outfitColors.treeRim} strokeWidth="1.05"/>
    <path d="m35.7 18 2.4 1.5 1.3 16.8-23.5 2.8" fill="none" stroke={outfitColors.treeInset} strokeWidth=".45"/>
  </g>
}

// Both awake outlines use the same line/quadratic sequence as the resting pane.
const restingPane = 'M9.83 9.5 L27.43 9.5 Q29.7 9.5 31.3 11.1 L36.9 16.7 Q38.5 18.3 38.5 20.57 L38.5 30.17 Q38.5 35.5 33.17 35.5 L9.83 35.5 Q4.5 35.5 4.5 30.17 L4.5 14.83 Q4.5 9.5 9.83 9.5 Z'

function CallingCard() {
  return <>
    <path className="janus-outfit-front-surface janus-companion-pane" d={restingPane}/>
    <g className="janus-outfit-front-detail janus-kid-letter">
      <path d="m5.4 13.8.9 19.9 29.9-1.2" fill="none" stroke={outfitColors.envelopeShadow} strokeWidth=".7"/>
      <path d="m6.3 32.9 8.5-7M36.8 31.9l-8-5.9" fill="none" stroke={outfitColors.envelopeFold} strokeWidth=".66"/>
      <path d="m4.5 18 15.4 11.2q1.2.8 2.4-.1l15.8-12.4" fill="none" stroke={outfitColors.envelopeEdge} strokeWidth=".85"/>
      <path d="m21.1 26.2 3.3 2.7-2.9 3.6-3.3-2.9Z" fill={outfitColors.seal} stroke={outfitColors.sealEdge} strokeWidth=".6"/>
      <path d="m20.1 29.3 1.1-1.3" fill="none" stroke={outfitColors.sealGlint} strokeWidth=".7"/>
    </g>
  </>
}

function UnitTwoArmor() {
  return <>
    <path className="janus-outfit-front-surface janus-companion-pane" d={restingPane}/>
    <g className="janus-outfit-front-detail">
      <path className="janus-pilot-visor" d="m8.7 16.2 22.8-.7 4.5 3.9-.3 6.2-4 3.6-19.7.2-5-4.1-.3-6.7Z"
        fill={outfitColors.pilotScreen} stroke={outfitColors.screenEdge} strokeWidth="1.05"/>
      <path className="janus-pilot-sync-line" d="m9.3 18.5 2.7-1h15.1" fill="none" stroke={outfitColors.syncLine} strokeWidth=".65"/>
      <g className="janus-pilot-armor-left">
        <path d="m4.8 15.2 4.6-3-1.1 6.4.2 5.8 4.1 4.2-2.2 3.2-5.8-4-1-8.1Z" fill={outfitColors.leftArmor} stroke={outfitColors.armorEdge} strokeWidth=".72"/>
        <path d="m4.9 22.1 1.5 1.4.3 2.4-1.5-1.6Z" fill={outfitColors.armorLight}/>
      </g>
      <g className="janus-pilot-armor-right">
        <path d="m36.3 15.5 3.2 3.7.2 8.1-5.6 4.9-2.5-3 4.1-4.1.2-6.6Z" fill={outfitColors.rightArmor} stroke={outfitColors.armorEdge} strokeWidth=".72"/>
        <path d="m37.3 23.7 1.4-1.6v2.4l-1.5 1.5Z" fill={outfitColors.armorLight}/>
      </g>
    </g>
  </>
}

function KidDetails() {
  return <>
    <g className="janus-kid-hat">
      <g transform="rotate(-8 18 12)">
        <path d="M8.8 11.2 7.7 1.8 9.8-.1h14.6l1.9 1.7-.8 9.4Z" fill={outfitColors.hat} stroke="var(--kid-outline)" strokeWidth="1.2"/>
        <path d="m9.1 7.3 16.6-.5-.2 3.9-16 .5Z" fill={outfitColors.hatBand}/>
        <path d="m4.2 10.8 25.5-.9 1.3.9-.6 1.4-25.6 1.5-2.2-1.2Z" fill={outfitColors.hat} stroke="var(--kid-outline)" strokeWidth="1.15"/>
      </g>
    </g>
    <path d="M32.3 24.1q4.4 1.4 4 5.1l-.4 2.8" fill="none" stroke="var(--kid-silver)" strokeWidth="1.1"/>
    <path d="m35.8 30.5 1.7 2.1-1.9 2-1.6-2.2Z" fill={outfitColors.gem} stroke="var(--kid-outline)" strokeWidth=".75"/>
    <circle cx="27" cy="21.8" r="5.85" fill={outfitColors.lens} stroke="var(--kid-outline)" strokeWidth="2.15"/>
    <circle cx="27" cy="21.8" r="5.85" fill="none" stroke="var(--kid-silver)" strokeWidth="1.15"/>
    <path className="janus-kid-glint" d="m31.3 14.8.7 2.5 2.5.65-2.5.7-.7 2.45-.65-2.45-2.5-.7 2.5-.65Z" fill={outfitColors.glint} stroke={outfitColors.glintEdge} strokeWidth=".35"/>
  </>
}

function PilotClip({ right = false }: { right?: boolean }) {
  return <g transform={right ? 'translate(45.2 .2) scale(-1 1)' : undefined}>
    <g className={'janus-pilot-clip ' + (right ? 'janus-pilot-right' : 'janus-pilot-left')}>
      <path d="m4.5 13.8 1.3-4.6 5.7-4.3 3.6.6.8 3.1-4.7 5.3-4.6 1.2Z" fill={outfitColors.helmet} stroke="var(--pilot-edge)" strokeWidth="1.05"/>
      <path d="m7.4 12 .5-2.4 4.5-3.1 2 .3-.2 1.25Z" fill={outfitColors.visor}/>
      <path className="janus-pilot-lamp" d="m11.2 8.6 1.3-1 1 .15-.18.65-2.1 1.5Z" fill="var(--lamp)"/>
    </g>
  </g>
}

function AsukaDetails() {
  return <>
    <path d="M7.2 12.8q1.4-4.6 8.1-5.6l10.3.2 7.3 2.8 4.4 4.9 1.5 5.7-3.9-3.3.6 3.1-4-3.8-1.1-3-3.5 1.4-6.2-4-1.6 3.2-6 2.7 1.9-3.8-4.8 2.6-3.2 5.4-.1-5.2-2.9 2.6Z"
      fill={outfitColors.hair} stroke="var(--pilot-hair-edge)" strokeWidth="1"/>
    <PilotClip /><PilotClip right />
    <path d="m5.5 29.8 5.6-2.4 6.4 4.1h7.6l7.1-4.2 4.7 2.8-.5 5.1-5.6 2.3H11.6l-5.8-2.6Z"
      fill={outfitColors.helmetPlate} stroke="var(--pilot-edge)" strokeWidth="1.15"/>
    <path d="m8 29.3 3.1-1.2 5 3.4-2 1.35-3.6-1.3Zm26.5-.1-2.6-1.2-5.2 3.5 1.9 1.35 3.8-1.5ZM16.8 30.4h8.8l-.7 2.3h-7.4Z" fill={outfitColors.helmetVent}/>
    <path d="m7.5 30.5 2.6.8-.9 1.3-2.6-.9Zm27 .1-2.6.8.8 1.25 2.5-.95Z" fill={outfitColors.badge}/>
    <g fill="none" stroke={outfitColors.insignia} strokeWidth=".9" strokeLinecap="square" strokeLinejoin="miter">
      <path d="M18.4 33.8h1.9v2.4h-1.9zM21.8 33.8h2.3V35h-2.3v1.2h2.3"/>
    </g>
  </>
}

const bulbs = [
  { x: 14.5, y: 35.1, color: outfitColors.bulbCoral },
  { x: 23.4, y: 36.4, color: outfitColors.bulbGold },
  { x: 33.0, y: 32.7, color: outfitColors.bulbRed },
  { x: 29.9, y: 22.1, color: outfitColors.bulbCream },
  { x: 24.2, y: 15.4, color: outfitColors.bulbAmber },
]
const foldedTree = 'M23 7 Q24 7 24.6 8 L30.2 14.8 Q31 15.9 30 16.7 L28.9 17.5 L34.5 21.5 Q35.6 22.4 34.6 23.7 L33 25.1 L37 28.6 Q38 29.5 38 30.6 L38 35.6 Q38 38 35.4 38 L10.2 38 Q7.6 38 7.6 35.6 L7.6 25.5 Q7.6 23.9 9.2 23.1 L13.1 21.1 L12.1 20.4 Q11 19.6 12 18.8 L17.5 15.5 L16.6 15 Q15.6 14.4 16.4 13.6 L21.4 8 Q22.1 7 23 7 Z'


function ChristmasTree() {
  return (
    <g className="janus-fir-tree">
      <path className="janus-fir-trunk" d="M19.9 35.3h6.8l-.3 6-5.8.1Z" strokeWidth="1"/>
      <path className="janus-fir-front" d={foldedTree} strokeWidth="1.15"/>
      <path className="janus-fir-facet" d="M23.2 8.8q.2 4.4 4.7 7.4l-4 .15q.1 2.3 4.1 5.6h-6.1" fill="none" strokeWidth=".65"/>
      <g className="janus-fir-lights">
        <path d="M16.8 15.4q4.8 2.4 9.2-1M12.1 21q10 5.3 19.5.3M9.7 33.2q11.7 7.8 25.9-2.1" fill="none" stroke="var(--cord)" strokeWidth=".72"/>
        {bulbs.map(({ x, y, color }, index) => (
          <circle key={x} className="janus-fir-bulb" cx={x} cy={y} r={index === 2 ? 1.48 : 1.32}
            style={{ '--lamp': color, '--order': index } as CSSProperties} />
        ))}
      </g>
      <g className="janus-fir-crown">
        <circle className="janus-fir-halo" cx="23" cy="7" r="3.3"/>
        <path className="janus-fir-star" d="m23 2.6 1.25 2.64 2.9.42-2.08 2.03.49 2.87L23 9.21l-2.56 1.35.49-2.87-2.08-2.03 2.9-.42Z" strokeWidth=".83"/>
      </g>
    </g>
  )
}

export function OutfitFace({ outfit }: { outfit: SpecialOutfit }) {
  const rear = <g className="janus-outfit-rear"><OutfitBackplate outfit={outfit} /></g>
  if (outfit === 'tree') return <>{rear}<ChristmasTree /></>
  return <>
    <g className="janus-outfit-dress">
      {outfit === 'kid'
        ? <g className="janus-kid-cape" stroke="var(--kid-outline)" strokeWidth="1.1">
          <path d="m11.7 25.8-5.5-.2-3 5.2-2.9 5.6 4.2-.7 1.1 2.4 6.4-5.3Z" fill={outfitColors.cape}/>
          <path d="M7.3 29.6 4.5 35l1.9-.8Z" fill={outfitColors.capeShade} stroke="none"/>
        </g>
        : <g fill={outfitColors.hairShadow} stroke="var(--pilot-hair-edge)" strokeWidth="1.1">
          <path d="M7.9 9.7q-4.5 1.1-4.7 7.2Q3.8 25.9 1 29.7l3.9-1-1.1 3.7q5.3-2.5 6.3-9.7l1-10.9Z"/>
          <path d="M34.1 9.8q5-.2 6.6 6.1l1.1 8.1 2.7 5.1-4.1-1.2 1.1 4.2q-5.4-2.7-6.4-11.4Z"/>
        </g>}
    </g>
    {rear}
    {outfit === 'kid' ? <CallingCard /> : <UnitTwoArmor />}
  </>
}

export function OutfitAccessories({ outfit }: { outfit: 'kid' | 'asuka' }) {
  return <svg className="janus-outfit-overlay janus-outfit-dress" viewBox="0 0 46 44" aria-hidden="true" focusable="false">
    {outfit === 'kid' ? <KidDetails /> : <AsukaDetails />}
  </svg>
}
