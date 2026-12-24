const P: Record<string, string> = {
  play: 'M4 2.5v11l9-5.5z', stop: 'M3.5 3.5h9v9h-9z', rec: 'M8 3a5 5 0 1 0 0 10A5 5 0 0 0 8 3z', plus: 'M7 3h2v4h4v2H9v4H7V9H3V7h4z',
  close: 'M4.2 3 8 6.8 11.8 3 13 4.2 9.2 8l3.8 3.8-1.2 1.2L8 9.2 4.2 13 3 11.8 6.8 8 3 4.2z', up: 'M8 4l5 6H3z', down: 'M8 12L3 6h10z',
  more: 'M3 6.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm5 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm5 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z',
  max: 'M2.5 2.5h11v11h-11zm2 2v7h7v-7z', undo: 'M6.5 3v2.8H9a4 4 0 0 1 0 8H5v-1.8h4a2.2 2.2 0 0 0 0-4.4H6.5v2.7L2.5 6.7z',
}
export const Icon = ({ n, flip }: { n: keyof typeof P; flip?: boolean }) => <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" fillRule="evenodd" aria-hidden style={flip ? { transform: 'scaleX(-1)' } : undefined}><path d={P[n]} /></svg>
