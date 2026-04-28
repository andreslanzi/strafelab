declare module '@g-loot/react-tournament-brackets' {
  import type { ComponentType, ReactNode } from 'react'

  interface Party {
    id: string | number
    name?: string
    resultText?: string
    isWinner?: boolean
    status?: string | null
    picture?: string
  }

  interface BracketMatch {
    id: string | number
    nextMatchId?: string | number | null
    tournamentRoundText?: string
    startTime?: string
    state?: string
    participants: Party[]
    [key: string]: any
  }

  interface MatchComponentProps {
    match: BracketMatch
    onMatchClick?: (args: any) => void
    onPartyClick?: (args: any) => void
    topParty?: Party
    bottomParty?: Party
    x?: number
    y?: number
    [key: string]: any
  }

  interface SVGViewerProps {
    width: number
    height: number
    children?: ReactNode
    SVGBackground?: string
    background?: string
    [key: string]: any
  }

  export const SingleEliminationBracket: ComponentType<{
    matches: BracketMatch[]
    matchComponent: ComponentType<MatchComponentProps>
    theme?: Record<string, any>
    options?: Record<string, any>
    svgWrapper?: ComponentType<any>
    onMatchClick?: (args: any) => void
    [key: string]: any
  }>

  export const DoubleEliminationBracket: ComponentType<{
    matches: BracketMatch[]
    matchComponent: ComponentType<MatchComponentProps>
    theme?: Record<string, any>
    options?: Record<string, any>
    svgWrapper?: ComponentType<any>
    [key: string]: any
  }>

  export const Match: ComponentType<MatchComponentProps>
  export const SVGViewer: ComponentType<SVGViewerProps>
}
